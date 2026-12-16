/**
 * Damage waiting on the creature it hit. A damage roll that hits one creature is kept on that creature
 * (flags.archud-pf2e.incoming, keyed by the damage message's id) until it's applied: by that creature's owner from the
 * flag on their portrait, by the attacker from their result card, or by PF2e's own chat card buttons. Applying it posts
 * PF2e's "damage taken" message, and that message clears the entry. With Automation's Apply damage automatically on,
 * a hit's damage is applied as it's rolled instead of waiting.
 *
 * One window writes these entries: the active GM's leading window, or, with no GM here, the window of the player who
 * rolled the damage when they own the creature it hit. The GM's damage queue lists every hit waiting in the scene.
 */
import { MODULE_ID, number, setting } from "./constants.mjs";
import { resultsVisible } from "./chat.mjs";
import { APPLY_KINDS, applyRoll } from "./damage-relay.mjs";
import { getCombatEconomy } from "./economy.mjs";
import { spendHudReaction } from "./execution.mjs";
import { attackLabel, degreeId } from "./outcomes.mjs";
import { isLeadWindow } from "./windows.mjs";

const FLAG = "incoming";
const HITS = new Set(["success", "criticalSuccess"]);
const MISSES = new Set(["failure", "criticalFailure"]);
const ATTACKS = new Set(["attack-roll", "spell-attack-roll"]);
/** How far back in the chat log to look for the attack roll a damage roll followed. */
const ATTACK_LOOKBACK = 30;

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const P = key => `ARCHUD.ActionHud.Incoming.${key}`;
const word = (key, fallback) => { const text = L(key); return text && text !== key ? text : fallback; };
const sameRef = (a, b) => Boolean(a && b && String(a) === String(b));

function resolve(ref) {
  if (!ref) return null;
  try { return globalThis.fromUuidSync?.(ref) ?? null; } catch { return null; }
}

/** The creature a damage message hit and its token, from PF2e's roll context. */
export function damageTarget(message) {
  const context = message?.flags?.pf2e?.context;
  if (context?.type !== "damage-roll" || !message.rolls?.length) return null;
  const ref = context.target ?? null;
  if (!ref?.token && !ref?.actor) return null;
  const token = resolve(ref.token);
  const tokenDocument = token?.documentName === "Token" ? token : token?.document ?? null;
  const actor = tokenDocument?.actor ?? resolve(ref.actor);
  if (!actor || actor.documentName !== "Actor") return null;
  return { actor, tokenDocument: tokenDocument ?? actor.getActiveTokens?.(true, true)?.[0] ?? null };
}

/** Whether a damage roll's whole total heals (PF2e's DamageRoll kinds). */
function heals(roll) {
  const kinds = roll?.kinds;
  return kinds instanceof Set && kinds.has("healing") && !kinds.has("damage");
}

/**
 * Whether a damage message should wait on the creature it hit: one target, not the roller itself, not healing, and not
 * from an attack that missed (damage rolled by hand after a miss stays with the attacker's card).
 */
export function waitsOnTarget(message) {
  const hit = damageTarget(message);
  if (!hit) return null;
  const context = message.flags.pf2e.context;
  if (MISSES.has(context.outcome) || heals(message.rolls[0])) return null;
  if (message.actor && sameRef(message.actor.uuid, hit.actor.uuid)) return null;
  return hit;
}

/** Whether this window writes the entries for this message: the active GM's leading window, else the roller's. */
export function writesFor(message, actor, { game = globalThis.game, lead = isLeadWindow } = {}) {
  const gm = game?.users?.activeGM ?? null;
  if (gm) return gm.id === game.user?.id && lead();
  return Boolean(message?.isAuthor && actor?.isOwner) && lead();
}

/** The damage messages waiting on a creature, oldest first; ones that are gone from the log are left out. */
export function waiting(actor, { messages = globalThis.game?.messages, hidden = null } = {}) {
  const entries = actor?.flags?.[MODULE_ID]?.[FLAG];
  if (!entries || typeof entries !== "object") return [];
  return Object.entries(entries)
    .map(([id, entry]) => ({ id, at: number(entry?.at), message: messages?.get?.(id) ?? null }))
    .filter(entry => entry.message && !hidden?.has?.(entry.id))
    .sort((a, b) => a.at - b.at);
}

/** The attack roll a damage message followed: the latest attack before it from the same item against the same creature. */
export function attackFor(message, { messages = globalThis.game?.messages } = {}) {
  const list = messages?.contents ?? [...(messages?.values?.() ?? [])];
  const index = list.findIndex(entry => entry?.id === message?.id);
  if (index < 0) return null;
  const context = message.flags?.pf2e?.context ?? {};
  const origin = message.flags?.pf2e?.origin?.uuid ?? null;
  for (let at = index - 1; at >= Math.max(0, index - ATTACK_LOOKBACK); at -= 1) {
    const entry = list[at];
    const check = entry?.flags?.pf2e?.context;
    if (!check || !ATTACKS.has(check.type)) continue;
    if (origin && !sameRef(entry.flags?.pf2e?.origin?.uuid, origin)) continue;
    const sameTarget = sameRef(check.target?.token, context.target?.token) || sameRef(check.target?.actor, context.target?.actor);
    if (!sameTarget) continue;
    return entry;
  }
  return null;
}

/** Whether the creature can Shield Block right now: a raised shield that isn't broken, and in an encounter a reaction left. */
export function canBlock(actor, { economy = getCombatEconomy(actor), enforce = setting("enforceEconomy", true) } = {}) {
  const shield = actor?.attributes?.shield;
  if (!shield?.raised || shield.broken || shield.destroyed) return false;
  return !enforce || !economy || economy.reactions > 0;
}

/** What a hit's card says about it: who made it with what, the attack's result and total, and the damage. */
function hitDetail(message, { messages = globalThis.game?.messages, user = globalThis.game?.user } = {}) {
  const context = message.flags?.pf2e?.context ?? {};
  const shown = resultsVisible(message);
  const attack = shown ? attackFor(message, { messages }) : null;
  const degree = shown ? degreeId(context.outcome ?? attack?.flags?.pf2e?.context?.outcome ?? null) : null;
  const attacker = message.token ?? null;
  const nameShown = user?.isGM || attacker?.playersCanSeeName !== false;
  const roll = message.rolls?.[0];
  const types = [...new Set((roll?.instances ?? []).map(instance => instance?.type).filter(Boolean))]
    .map(type => word(globalThis.CONFIG?.PF2E?.damageTypes?.[type] ?? type, type)).join(", ");
  return {
    img: attacker?.texture?.src ?? message.actor?.img ?? "", by: nameShown ? attacker?.name || message.actor?.name || "" : "", item: message.item?.name ?? "",
    degree: degree ?? "", degLabel: degree ? attackLabel(degree) : "",
    attack: attack?.rolls?.[0] ? String(number(attack.rolls[0].total)) : "",
    total: String(number(roll?.total)), types
  };
}

/** Damage, Half and Double, and Block as a toggle when the creature can Shield Block. */
function applyButtons(actor, { block = false, apply = "applyIncoming", toggle = "toggleIncomingBlock" } = {}) {
  const buttons = APPLY_KINDS.map(entry => ({
    kind: entry.kind, action: apply, multiplier: entry.multiplier, suggested: entry.multiplier === 1,
    label: word(entry.label, entry.kind), tooltip: word(entry.tip, entry.kind), icon: entry.icon ?? "", img: entry.img ?? ""
  }));
  if (canBlock(actor)) {
    buttons.push({ kind: "block", action: toggle, on: Boolean(block), label: word("PF2E.DamageButton.ShieldBlockShort", "Block"),
      tooltip: word("PF2E.DamageButton.ShieldBlockContext", "Shield Block"), icon: "fa-solid fa-shield-blank" });
  }
  return buttons;
}

/**
 * What the hero column shows for the damage waiting on its creature: the flag (the first hit's damage and how many
 * wait) and, while it's open, the card for the first hit. Null when nothing waits or the user doesn't own the creature.
 */
export function incomingView(actor, { open = false, block = false, hidden = null, messages = globalThis.game?.messages, user = globalThis.game?.user } = {}) {
  if (!actor?.isOwner) return null;
  const list = waiting(actor, { messages, hidden });
  if (!list.length) return null;
  const first = list[0];
  const total = String(number(first.message.rolls[0]?.total));
  const count = list.length;
  const view = { id: first.id, count, more: count > 1, total, open: Boolean(open), flagLabel: F(P("FlagLabel"), { total }) };
  if (!open) return view;
  const detail = hitDetail(first.message, { messages, user });
  return {
    ...view,
    card: {
      img: detail.img, from: detail.item || detail.by || L(P("Damage")),
      of: count > 1 ? F(P("Of"), { index: 1, count }) : "",
      degree: detail.degree, degLabel: detail.degLabel, attack: detail.attack,
      total, buttons: applyButtons(actor, { block })
    }
  };
}

/** The creatures hits can wait on: the viewed scene's tokens and the combat's creatures, each once. */
function queueActors({ scene = globalThis.canvas?.scene ?? globalThis.game?.scenes?.viewed ?? null, combat = globalThis.game?.combat ?? null } = {}) {
  const seen = new Map();
  const add = (actor, tokenDocument) => {
    const key = actor?.uuid ?? actor?.id;
    if (key && !seen.has(key)) seen.set(key, { actor, tokenDocument: tokenDocument ?? null });
  };
  for (const token of scene?.tokens ?? []) add(token.actor, token);
  for (const combatant of combat?.combatants ?? []) add(combatant.actor, combatant.token);
  return [...seen.values()];
}

/**
 * The GM's damage queue: every hit waiting on any creature in the scene or the combat, oldest first, each with what its
 * card says and its buttons. Hits taken from the queue in this window stay out until their entry clears.
 */
export function queueEntries({ hidden = null, block = null, messages = globalThis.game?.messages, user = globalThis.game?.user, scene, combat } = {}) {
  const rows = [];
  for (const { actor, tokenDocument } of queueActors({ scene, combat })) {
    for (const entry of waiting(actor, { messages, hidden })) {
      const { img: fromImg, ...detail } = hitDetail(entry.message, { messages, user });
      rows.push({
        id: entry.id, at: entry.at, actor: actor.uuid ?? "", name: tokenDocument?.name || actor.name || "", img: actor.img || tokenDocument?.texture?.src || "",
        fromImg, ...detail, buttons: applyButtons(actor, { block: Boolean(block?.has?.(entry.id)), apply: "applyQueued", toggle: "toggleQueuedBlock" })
      });
    }
  }
  return rows.sort((a, b) => a.at - b.at);
}

/** Keep a damage message on the creature it hit, or apply it now with Apply damage automatically on. */
export async function queueDamage(message, { game = globalThis.game, lead = isLeadWindow } = {}) {
  const hit = waitsOnTarget(message);
  if (!hit || !writesFor(message, hit.actor, { game, lead })) return false;
  const outcome = message.flags.pf2e.context.outcome;
  if (setting("autoApplyDamage", false) && HITS.has(outcome) && hit.tokenDocument) {
    await applyRoll({ roll: message.rolls[0], tokenDocument: hit.tokenDocument, item: message.item ?? null, sourceId: message.id });
    return true;
  }
  await hit.actor.setFlag(MODULE_ID, `${FLAG}.${message.id}`, { at: Date.now() });
  return true;
}

/**
 * PF2e's "damage taken" message clears the hit it came from: the one named in flags.archud-pf2e.source when the HUD
 * applied it, otherwise (PF2e's chat card buttons) the oldest hit waiting from the same item.
 */
export async function settleDamage(message, { game = globalThis.game, lead = isLeadWindow } = {}) {
  if (message?.flags?.pf2e?.context?.type !== "damage-taken") return false;
  const actor = message.actor ?? null;
  const entries = actor?.flags?.[MODULE_ID]?.[FLAG];
  if (!entries || !Object.keys(entries).length || !writesFor(message, actor, { game, lead })) return false;
  const source = message.flags?.[MODULE_ID]?.source ?? null;
  let id = null;
  if (source) id = Object.hasOwn(entries, source) ? source : null;
  else {
    const origin = message.flags?.pf2e?.origin?.uuid ?? null;
    if (origin) id = waiting(actor, { messages: game?.messages }).find(entry => sameRef(entry.message.flags?.pf2e?.origin?.uuid, origin))?.id ?? null;
  }
  if (!id) return false;
  await actor.unsetFlag(MODULE_ID, `${FLAG}.${id}`);
  return true;
}

/** Take a hit off the creature without applying it (its owner, or the GM). */
export async function dismissIncoming(actor, id) {
  if (!actor?.isOwner || !id || !actor.flags?.[MODULE_ID]?.[FLAG]?.[id]) return false;
  await actor.unsetFlag(MODULE_ID, `${FLAG}.${id}`);
  return true;
}

/** Apply a waiting hit from its owner's card. Resolves true once PF2e has applied it. */
export async function applyIncoming(actor, id, { multiplier = 1, shieldBlock = false, messages = globalThis.game?.messages } = {}) {
  const entry = waiting(actor, { messages }).find(item => item.id === id);
  if (!entry || !actor.isOwner) return false;
  const hit = damageTarget(entry.message);
  const tokenDocument = hit?.tokenDocument ?? actor.getActiveTokens?.(true, true)?.[0] ?? null;
  if (!tokenDocument) return false;
  const blocking = Boolean(shieldBlock) && multiplier > 0 && canBlock(actor);
  const shieldImg = actor.heldShield?.img ?? "";
  const applied = await applyRoll({ roll: entry.message.rolls[0], tokenDocument, multiplier, item: entry.message.item ?? null, shieldBlock: blocking, sourceId: entry.id });
  // Shield Block is a reaction: blocking spends it.
  if (applied && blocking) await spendHudReaction(actor, { name: word("PF2E.DamageButton.ShieldBlockContext", "Shield Block"), img: shieldImg });
  return applied;
}

/** When a combat ends, the hits still waiting on its creatures go with it. */
export async function clearForCombat(combat, { game = globalThis.game, lead = isLeadWindow } = {}) {
  const gm = game?.users?.activeGM ?? null;
  if (!gm || gm.id !== game.user?.id || !lead()) return;
  for (const combatant of combat?.combatants ?? []) {
    const actor = combatant.actor;
    if (actor?.flags?.[MODULE_ID]?.[FLAG]) await actor.unsetFlag(MODULE_ID, FLAG);
  }
}

export function registerIncoming() {
  const hooks = globalThis.Hooks;
  hooks.on("createChatMessage", message => {
    const type = message?.flags?.pf2e?.context?.type;
    const work = type === "damage-roll" ? queueDamage(message) : type === "damage-taken" ? settleDamage(message) : null;
    work?.catch?.(error => console.error(`${MODULE_ID} | incoming damage`, error));
  });
  hooks.on("deleteCombat", combat => { clearForCombat(combat).catch(error => console.error(`${MODULE_ID} | incoming damage`, error)); });
}
