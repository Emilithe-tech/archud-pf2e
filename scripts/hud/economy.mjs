import { MODULE_ID, number, setting } from "./constants.mjs";
import { storedBundle } from "./bundles.mjs";
import { conditionValue, getCondition, hasCondition, isIncapacitated, landSpeed } from "./pf2e.mjs";
import { actsIndependently, companionSeat, isOrderBundle } from "./companions.mjs";

const whole = value => Math.max(0, Math.floor(number(value)));
const FLAG = "economy";

/** The creature's combatant, or for a minion or an eidolon its seat on its master's combatant (companions.mjs). */
export function combatantForActor(actor, combat = globalThis.game?.combat) {
  if (!actor || !combat) return null;
  return Array.from(combat.combatants ?? []).find(combatant => combatant.actor?.id === actor.id || (actor.uuid && combatant.actor?.uuid === actor.uuid))
    ?? companionSeat(actor, combat);
}

export function isActiveCombatant(combatant, combat = combatant?.combat ?? globalThis.game?.combat) {
  return Boolean(combatant && combat?.combatant?.id === combatant.id);
}

/**
 * Actions and reactions a creature gets at the start of its turn under the PF2e
 * three-action economy: 3 actions and 1 reaction, +1 action when quickened, and
 * actions lost to the higher of stunned and slowed.
 */
export function actionLimits(actor) {
  const notes = [];
  const incapacitated = isIncapacitated(actor);
  if (incapacitated) {
    notes.push(`${incapacitated[0].toUpperCase()}${incapacitated.slice(1)}: can't act`);
    return { actions: 0, reactions: 0, notes };
  }
  const quickened = hasCondition(actor, "quickened") ? 1 : 0;
  if (quickened) notes.push("Quickened +1");
  const stunnedCondition = getCondition(actor, "stunned");
  const stunnedHasValue = stunnedCondition && (stunnedCondition.value ?? stunnedCondition.system?.value?.value) != null;
  if (stunnedCondition && !stunnedHasValue) {
    notes.push("Stunned (duration): can't act");
    return { actions: 0, reactions: 0, notes };
  }
  const stunned = stunnedCondition ? conditionValue(actor, "stunned") : 0;
  const slowed = conditionValue(actor, "slowed");
  const lost = Math.max(stunned, slowed);
  if (lost) notes.push(stunned >= slowed ? `Stunned ${stunned} −${lost}` : `Slowed ${slowed} −${lost}`);
  const extraReactions = whole(actor?.getFlag?.(MODULE_ID, "extraReactions"));
  if (extraReactions) notes.push(`Extra reactions +${extraReactions}`);
  return { actions: Math.max(0, 3 + quickened - lost), reactions: 1 + extraReactions, notes };
}

/**
 * A minion's actions on its master's turn: 2 once commanded, else 1 if it acts on its own, else none; never more than
 * its conditions leave it, and no reactions.
 */
export function minionLimits(actor, { commanded = false } = {}) {
  const base = actionLimits(actor);
  const independent = actsIndependently(actor);
  const cap = commanded ? 2 : independent ? 1 : 0;
  const notes = [...base.notes, commanded ? "Commanded: 2 actions" : independent ? "Not commanded: 1 action" : "Not commanded: no actions"];
  return { actions: Math.min(cap, base.actions), reactions: 0, notes, independent };
}

/** What a creature gets at the start of its turn: a minion's seat by the minion rules, everyone else by actionLimits. */
function turnLimits(combatant, actor, stored = {}) {
  return combatant?.isSeat && combatant.kind === "minion" ? minionLimits(actor, { commanded: Boolean(stored.commanded) }) : actionLimits(actor);
}

export function movementDistanceForHistory(token, history = []) {
  const waypoints = Array.from(history ?? []);
  if (waypoints.length < 2 || typeof token?.measureMovementPath !== "function") return 0;
  const measurement = token.measureMovementPath(waypoints) ?? {};
  const cost = Number(measurement.cost);
  if (Number.isFinite(cost) && cost > 0) return cost;
  return Math.max(0, number(measurement.distance));
}

/** Each Stride covers up to the creature's Speed, so movement costs one action per Speed (rounded up). */
export function movementActionCost(distance, speed = 25) {
  const spent = Math.max(0, number(distance));
  const limit = Math.max(1, number(speed, 25));
  return spent > 0 ? Math.ceil(spent / limit) : 0;
}

/**
 * The token's recorded path for this turn. The economy remembers the last movement recorded when the turn began (`from`):
 * the path starts where that movement ended. Foundry 14 clears every token's history at the start of each turn, before
 * or after the economy is set up; with that movement gone, the whole history is this turn's. An economy kept from before
 * (`from` undefined) has only how long the history was.
 */
export function turnMovementHistory(token, start = 0, from = undefined) {
  const history = Array.from(token?.movementHistory ?? token?._source?._movementHistory ?? []);
  if (typeof from === "string") {
    const at = from ? history.findLastIndex(waypoint => waypoint?.movementId === from) : -1;
    return at >= 0 ? history.slice(at) : history;
  }
  const offset = whole(start);
  return history.length >= offset ? history.slice(offset) : history;
}

/** The movement the token's history ends with: where the next turn's path starts. */
export const lastMovementId = token => String(Array.from(token?.movementHistory ?? []).at(-1)?.movementId ?? "");
const movementFromOf = stored => (typeof stored?.movementFrom === "string" ? stored.movementFrom : undefined);

/**
 * How moving spends Strides (the GM's Movement cost): "speed", moves add up and another action is taken once they pass
 * the creature's Speed; "move", each time the token moves is a Stride of its own (a move longer than its Speed, more).
 */
export const movementMode = () => (setting("movementCost", "speed") === "move" ? "move" : "speed");

export function movementSpent(actor, combat = globalThis.game?.combat, stored = storedEconomy(combatantForActor(actor, combat))) {
  const token = combatantForActor(actor, combat)?.token;
  const history = turnMovementHistory(token, stored?.movementStart, movementFromOf(stored));
  try {
    return movementDistanceForHistory(token, history);
  } catch (error) {
    console.warn(`${MODULE_ID} | Could not measure recorded token movement`, error);
    return 0;
  }
}

export function economyCycleKey(combat = globalThis.game?.combat) {
  if (!combat) return "outside-combat";
  return `${combat.id}:${whole(combat.round)}:${combat.combatant?.id ?? "none"}`;
}

export function storedEconomy(combatant) {
  return combatant?.flags?.[MODULE_ID]?.[FLAG] ?? {};
}

export function getCombatEconomy(actor, combat = globalThis.game?.combat) {
  const combatant = combatantForActor(actor, combat);
  if (!combatant) return null;
  const stored = storedEconomy(combatant);
  const live = turnLimits(combatant, actor, stored);
  const limits = { actions: whole(stored.maxActions ?? live.actions), reactions: whole(stored.maxReactions ?? live.reactions) };
  const speed = landSpeed(actor);
  const movementUsed = setting("trackMovement", true) ? movementSpent(actor, combat, stored) : 0;
  const remainder = movementUsed % speed;
  // Each move its own Stride: the next one goes the whole Speed.
  const movement = movementMode() === "move" || movementUsed === 0 ? speed : remainder === 0 ? 0 : speed - remainder;
  const active = isActiveCombatant(combatant, combat);
  return {
    combatant,
    key: String(stored.key ?? ""),
    actions: whole(stored.actions ?? limits.actions),
    reactions: whole(stored.reactions ?? limits.reactions),
    // The multiple attack penalty is a thing of your own turn: a Reactive Strike on someone else's is made without it.
    attacks: active ? whole(stored.attacks) : 0,
    movement,
    speed,
    movementUsed,
    movementActions: movementActionCost(movementUsed, speed),
    limits,
    movementStart: whole(stored.movementStart),
    movementFrom: movementFromOf(stored),
    notes: stored.notes ?? live.notes,
    // actions an activity used this turn already paid for (bundles.mjs); a command opens none
    bundle: isOrderBundle(actor, stored.bundle) ? null : stored.bundle ?? null,
    // a minion given its commands this turn (companions.mjs)
    commanded: Boolean(stored.commanded),
    active
  };
}

export function canUpdateCombatant(combatant) {
  const user = globalThis.game?.user;
  return Boolean(user?.isGM || combatant?.isOwner || combatant?.testUserPermission?.(user, "OWNER"));
}

/** The plain stored fields of an economy, used for writes and undo snapshots. */
export function economySnapshot(economy, combat = globalThis.game?.combat) {
  if (!economy) return null;
  return {
    key: economy.key || economyCycleKey(combat),
    actions: whole(economy.actions),
    reactions: whole(economy.reactions),
    attacks: whole(economy.attacks),
    maxActions: whole(economy.limits?.actions ?? economy.maxActions),
    maxReactions: whole(economy.limits?.reactions ?? economy.maxReactions),
    movementStart: whole(economy.movementStart),
    ...(typeof economy.movementFrom === "string" ? { movementFrom: economy.movementFrom } : {}),
    notes: Array.isArray(economy.notes) ? [...economy.notes] : [],
    bundle: storedBundle(economy.bundle),
    commanded: Boolean(economy.commanded)
  };
}

export async function resetCombatEconomy(combatant, combat = combatant?.combat ?? globalThis.game?.combat) {
  if (!combatant?.actor || !canUpdateCombatant(combatant)) return null;
  if (combatant.isSeat) return resetSeat(combatant, combat);
  const limits = actionLimits(combatant.actor);
  const movementStart = Array.from(combatant.token?.movementHistory ?? []).length;
  const movementFrom = lastMovementId(combatant.token);
  const economy = { key: economyCycleKey(combat), actions: limits.actions, reactions: limits.reactions, attacks: 0, maxActions: limits.actions, maxReactions: limits.reactions, movementStart, movementFrom, notes: limits.notes, bundle: null };
  // A new turn: the old turn's history goes, and anything still readied is lost.
  await combatant.update({ [`flags.${MODULE_ID}.${FLAG}`]: economy, [`flags.${MODULE_ID}.undoHistory`]: [], [`flags.${MODULE_ID}.held`]: [] });
  return economy;
}

/** A companion's new turn: a minion's own economy, not yet commanded; an eidolon's movement, after its summoner's economy. */
async function resetSeat(seat, combat) {
  const key = economyCycleKey(combat);
  if (seat.kind === "eidolon") {
    const shared = storedEconomy(seat.master);
    if (shared.key !== key) await resetCombatEconomy(seat.master, combat);
    await seat.reset(key);
    return storedEconomy(seat.master);
  }
  const limits = minionLimits(seat.actor);
  const economy = { actions: limits.actions, reactions: 0, attacks: 0, maxActions: limits.actions, maxReactions: 0, notes: limits.notes, bundle: null, commanded: false };
  await seat.reset(key, economy);
  return { ...economy, key };
}

/** Reset the economy once per turn, at the start of the creature's own turn. */
export async function ensureCombatEconomy(actor, combat = globalThis.game?.combat) {
  const economy = getCombatEconomy(actor, combat);
  if (!economy) return null;
  if (economy.key === economyCycleKey(combat) || !economy.active) return economy;
  if (!canUpdateCombatant(economy.combatant)) return economy;
  await resetCombatEconomy(economy.combatant, combat);
  return getCombatEconomy(actor, combat);
}

/** Work out the economy after paying a cost. Returns null when the creature can't afford it. */
export function economyAfter(economy, cost = {}, { attack = false, enforce = setting("enforceEconomy", true) } = {}) {
  if (!economy) return null;
  const next = economySnapshot(economy);
  const type = cost.type ?? "action";
  if (type === "reaction") {
    const reactions = Math.max(0, whole(cost.reactions ?? 1));
    if (enforce && reactions > next.reactions) return null;
    next.reactions = Math.max(0, next.reactions - reactions);
  } else if (type === "action") {
    const actions = whole(cost.actions);
    if (enforce && actions > next.actions) return null;
    next.actions = Math.max(0, next.actions - actions);
  }
  if (attack) next.attacks += 1;
  return next;
}

/** MAP step for the next attack: 0 for the first, 1 for the second, 2 for every one after. */
export function mapIndex(economy) {
  return Math.min(2, whole(economy?.attacks));
}

/**
 * Give a minion its commands for the turn: up to 2 actions in all, less what it has already used on its own. Nothing
 * for a creature that isn't a minion with a seat, or one already commanded.
 */
export async function commandCompanion(actor, combat = globalThis.game?.combat) {
  const economy = await ensureCombatEconomy(actor, combat);
  const seat = economy?.combatant;
  if (!seat?.isSeat || seat.kind !== "minion" || !economy.active || economy.commanded || !canUpdateCombatant(seat)) return null;
  const used = Math.max(0, economy.limits.actions - economy.actions);
  const limits = minionLimits(actor, { commanded: true });
  const next = { ...economySnapshot(economy, combat), actions: Math.max(0, limits.actions - used), maxActions: limits.actions, notes: limits.notes, commanded: true };
  await seat.update({ [`flags.${MODULE_ID}.${FLAG}`]: next });
  return getCombatEconomy(actor, combat);
}

/** Take back a minion's commands (an undone Command): what it would have without them, less what it has used. */
export async function uncommandCompanion(actor, combat = globalThis.game?.combat) {
  const economy = getCombatEconomy(actor, combat);
  const seat = economy?.combatant;
  if (!seat?.isSeat || seat.kind !== "minion" || !economy.commanded || !canUpdateCombatant(seat)) return null;
  const used = Math.max(0, economy.limits.actions - economy.actions);
  const limits = minionLimits(actor, { commanded: false });
  const next = { ...economySnapshot(economy, combat), actions: Math.max(0, limits.actions - used), maxActions: limits.actions, notes: limits.notes, commanded: false };
  await seat.update({ [`flags.${MODULE_ID}.${FLAG}`]: next });
  return getCombatEconomy(actor, combat);
}
