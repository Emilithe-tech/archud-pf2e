/**
 * Companions in an encounter: minions (animal companions, familiars, summoned creatures) and eidolons. PF2e keeps
 * creatures with the minion or eidolon trait out of the combat tracker: they act on their master's turn. The HUD gives
 * such a creature a seat on its master's combatant, an object that stands in for a combatant:
 * - a minion keeps its own economy, history and readied actions in the master's flags (companions.<key>). It can use
 *   only 2 actions on its master's turn, when commanded, and no reactions; one that acts on its own gets 1 action
 *   without a command.
 * - an eidolon shares its summoner's actions, reaction and multiple attack penalty, so its seat reads and writes the
 *   summoner's own economy and history; only where its own movement starts is kept apart.
 */
import { MODULE_ID } from "./constants.mjs";

export const traitsOf = actor => new Set([...(actor?.system?.traits?.value ?? []), ...(actor?.traits ?? [])].map(String));

/** "eidolon", "minion" or null. */
export function companionKind(actor) {
  if (!actor) return null;
  const traits = traitsOf(actor);
  if (traits.has("eidolon")) return "eidolon";
  if (traits.has("minion") || actor.type === "familiar") return "minion";
  return null;
}

/** Where a companion's seat keeps its data: its own actor, or its token when the token isn't linked (summons). */
export function seatKey(actor) {
  const token = actor?.isToken ? actor.token : null;
  return token?.id ? `token-${token.id}` : String(actor?.id ?? "");
}

/**
 * The combatant that is this creature. Unlinked tokens of one creature share its actor id, so a token's actor is
 * found by its token; the actor id alone only finds a creature that isn't a token's own copy.
 */
export function realCombatant(actor, combat) {
  if (!actor || !combat) return null;
  const combatants = Array.from(combat.combatants ?? []);
  const exact = combatants.find(combatant => combatant.actor === actor || (actor.uuid && combatant.actor?.uuid === actor.uuid));
  if (exact) return exact;
  const token = actor.isToken ? actor.token : null;
  if (token?.id) return combatants.find(combatant => (combatant.tokenId ?? combatant.token?.id) === token.id) ?? null;
  return combatants.find(combatant => combatant.actor?.id === actor.id && !combatant.actor?.isToken)
    ?? combatants.find(combatant => combatant.actor?.id === actor.id) ?? null;
}

function actorByRef(ref, { actors = globalThis.game?.actors } = {}) {
  if (!ref) return null;
  if (typeof ref === "string") return actors?.get?.(ref) ?? globalThis.fromUuidSync?.(ref) ?? null;
  return (ref.uuid ? globalThis.fromUuidSync?.(ref.uuid) : null) ?? (ref.id ? actors?.get?.(ref.id) : null) ?? null;
}

/**
 * The creature a companion acts for: a familiar's master, the summoner PF2e Summons Assistant records, the master
 * PF2e Toolbelt's shared data names, else the character in the encounter that the companion's player owns.
 */
export function companionMaster(actor, { combat = globalThis.game?.combat, users = globalThis.game?.users } = {}) {
  if (!companionKind(actor) || !combat) return null;
  const named = [
    actor.type === "familiar" ? actor.master ?? null : null,
    actorByRef(actor.flags?.["pf2e-summons-assistant"]?.summoner),
    actorByRef(actor.flags?.["pf2e-toolbelt"]?.shareData?.data?.master)
  ].find(Boolean);
  if (named) return realCombatant(named, combat) ? named : null;
  const owners = Array.from(users ?? []).filter(user => !user.isGM && actor.testUserPermission?.(user, "OWNER"));
  if (!owners.length) return null;
  const characters = Array.from(combat.combatants ?? []).map(combatant => combatant.actor)
    .filter(candidate => candidate && candidate.id !== actor.id && candidate.type === "character" && !companionKind(candidate)
      && owners.some(user => candidate.testUserPermission?.(user, "OWNER")));
  const assigned = characters.find(candidate => owners.some(user => user.character?.id === candidate.id));
  return assigned ?? (characters.length === 1 ? characters[0] : null);
}

/** Whether a minion gets 1 action on its master's turn without a command: a familiar's Independent ability, a mature companion. */
export function actsIndependently(actor) {
  const own = actor?.getFlag?.(MODULE_ID, "independent") ?? actor?.flags?.[MODULE_ID]?.independent;
  if (typeof own === "boolean") return own;
  const slugs = Array.from(actor?.items ?? []).map(item => String(item?.slug ?? item?.system?.slug ?? ""));
  return slugs.some(slug => slug === "independent" || slug.startsWith("mature"));
}

/** A companion's place in the encounter, on its master's combatant. */
export class CompanionSeat {
  constructor(actor, master, kind) {
    this.actor = actor;
    this.master = master;
    this.kind = kind;
    this.key = seatKey(actor);
    this.isSeat = true;
  }

  get id() { return this.master.id; }
  get combat() { return this.master.combat; }
  get initiative() { return this.master.initiative; }
  get isOwner() { return Boolean(this.master.isOwner); }
  testUserPermission(user, level) { return Boolean(this.master.testUserPermission?.(user, level)); }

  /** The companion's token document. */
  get token() {
    return this.actor.token ?? this.actor.getActiveTokens?.(false, true)?.[0] ?? null;
  }

  historyLength() {
    return Array.from(this.token?.movementHistory ?? []).length;
  }

  get #root() { return this.master.flags?.[MODULE_ID] ?? {}; }

  /** The seat's own data on the master's combatant. */
  get own() { return this.#root.companions?.[this.key] ?? {}; }

  get flags() {
    if (this.kind === "minion") return { [MODULE_ID]: this.own };
    const { companions: _companions, ...shared } = this.#root;
    const own = this.own;
    if (shared.economy) {
      // The shared economy, with this eidolon's own movement for the turn; until it's set this turn, the economy reads as stale.
      const current = own.key && own.key === shared.economy.key;
      shared.economy = { ...shared.economy, key: current ? shared.economy.key : "", movementStart: current ? Number(own.movementStart) || 0 : this.historyLength() };
    }
    return { [MODULE_ID]: shared };
  }

  getFlag(scope, key) {
    return scope === MODULE_ID ? this.flags[MODULE_ID]?.[key] : this.master.getFlag?.(scope, key);
  }

  async setFlag(scope, key, value) {
    return this.update({ [`flags.${scope}.${key}`]: value });
  }

  async unsetFlag(scope, key) {
    return this.update({ [`flags.${scope}.-=${key}`]: null });
  }

  /** Writes to this module's flags go to the master's combatant: into the seat's own data, or (an eidolon) the shared data. */
  async update(changes = {}) {
    const prefix = `flags.${MODULE_ID}.`;
    const out = {};
    for (const [path, value] of Object.entries(changes)) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (this.kind === "minion") out[`${prefix}companions.${this.key}.${rest}`] = value;
      else if (rest === "economy" && value && typeof value === "object") out[path] = { ...value, movementStart: Number(this.#root.economy?.movementStart) || 0 };
      else out[path] = value;
    }
    if (Object.keys(out).length) await this.master.update(out);
    return this;
  }

  /** Forget the movement of earlier turns, as Foundry does for combatants' tokens when a turn starts. */
  async clearMovement() {
    const token = this.token;
    if (!token?._source?._movementHistory?.length || !token.canUserModify?.(globalThis.game?.user, "update")) return;
    try {
      await token.clearMovementHistory?.();
    } catch (error) {
      console.warn(`${MODULE_ID} | Couldn't clear ${this.actor?.name}'s movement history`, error);
    }
  }

  /** A new turn for the seat: a minion's own economy; an eidolon's own movement (the summoner's economy resets with the summoner). */
  async reset(key, economy) {
    await this.clearMovement();
    const movementStart = this.historyLength();
    const path = `flags.${MODULE_ID}.companions.${this.key}`;
    if (this.kind === "eidolon") return this.master.update({ [path]: { key, movementStart } });
    return this.master.update({ [path]: { economy: { ...economy, key, movementStart }, undoHistory: [], held: [] } });
  }
}

/** The seat for a companion whose master is in the encounter. */
export function companionSeat(actor, combat = globalThis.game?.combat) {
  const kind = companionKind(actor);
  if (!kind || !combat) return null;
  const master = realCombatant(companionMaster(actor, { combat }), combat);
  return master ? new CompanionSeat(actor, master, kind) : null;
}

/** A master's companions with a token on the scene. */
export function companionsOf(master, { tokens = globalThis.canvas?.tokens?.placeables ?? [], combat = globalThis.game?.combat } = {}) {
  if (!master) return [];
  const seen = new Set();
  const out = [];
  for (const token of tokens) {
    const actor = token?.actor;
    if (!actor || seen.has(seatKey(actor)) || !companionKind(actor)) continue;
    const owner = companionMaster(actor, { combat });
    if (owner && (owner.id === master.id || (owner.uuid && owner.uuid === master.uuid))) {
      seen.add(seatKey(actor));
      out.push(actor);
    }
  }
  return out;
}

/** What each command action orders. */
const ORDERS = Object.freeze({ "command-an-animal": "animal", "command-a-construct": "construct", "command-a-thrall": "thrall" });

const slugOf = text => String(text ?? "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-");

/** "animal", "construct" or "thrall" for Command an Animal, Command a Construct and Command a Thrall; else null. */
export function orderTrait(action) {
  if (!action || !["system-action", "item-action"].includes(action.kind)) return null;
  return ORDERS[action.actionSlug] ?? ORDERS[action.slug] ?? ORDERS[slugOf(action.name)] ?? null;
}

/** Whether an activity in progress was opened by a command: what a command's text lists is the commanded creature's to do. */
export function isOrderBundle(actor, bundle) {
  if (!bundle) return false;
  const item = bundle.itemId ? actor?.items?.get?.(bundle.itemId) : null;
  return Boolean(orderTrait({ kind: "item-action", slug: String(item?.slug ?? item?.system?.slug ?? ""), name: bundle.name }));
}

/** Whether a chat message is a use of Command an Animal. */
export function isCommandAnAnimal(message) {
  const context = message?.flags?.pf2e?.context;
  const options = Array.from(context?.options ?? []).map(String);
  return options.includes("action:command-an-animal") || String(message?.flags?.pf2e?.origin?.slug ?? "") === "command-an-animal";
}

/**
 * The companion a Command an Animal message commands: the animal it targets, if that's one of the commander's minions,
 * else the commander's only animal minion on the scene.
 */
export function commandedBy(message, commander, { tokens = globalThis.canvas?.tokens?.placeables ?? [], combat = globalThis.game?.combat } = {}) {
  if (!commander || !isCommandAnAnimal(message)) return null;
  const minions = companionsOf(commander, { tokens, combat }).filter(actor => companionKind(actor) === "minion");
  const target = message.flags.pf2e.context?.target;
  const aimed = target ? minions.find(actor => [actor.uuid, actor.token?.uuid].filter(Boolean).some(uuid => uuid === target.actor || uuid === target.token)) : null;
  if (aimed) return aimed;
  const animals = minions.filter(actor => traitsOf(actor).has("animal"));
  return animals.length === 1 ? animals[0] : null;
}
