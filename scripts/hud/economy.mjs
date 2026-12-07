import { MODULE_ID, number, setting } from "./constants.mjs";
import { storedBundle } from "./bundles.mjs";
import { conditionValue, getCondition, hasCondition, isIncapacitated, landSpeed } from "./pf2e.mjs";

const whole = value => Math.max(0, Math.floor(number(value)));
const FLAG = "economy";

export function combatantForActor(actor, combat = globalThis.game?.combat) {
  if (!actor || !combat) return null;
  return Array.from(combat.combatants ?? []).find(combatant => combatant.actor?.id === actor.id || (actor.uuid && combatant.actor?.uuid === actor.uuid)) ?? null;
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
 * The token's recorded path for this turn. The economy remembers how long the
 * history was when the turn began, so this works whether or not Foundry clears
 * movement history at the start of each turn.
 */
export function turnMovementHistory(token, start = 0) {
  const history = Array.from(token?.movementHistory ?? token?._source?._movementHistory ?? []);
  const offset = whole(start);
  return history.length >= offset ? history.slice(offset) : history;
}

export function movementSpent(actor, combat = globalThis.game?.combat, start = storedEconomy(combatantForActor(actor, combat)).movementStart) {
  const token = combatantForActor(actor, combat)?.token;
  const history = turnMovementHistory(token, start);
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
  const live = actionLimits(actor);
  const limits = { actions: whole(stored.maxActions ?? live.actions), reactions: whole(stored.maxReactions ?? live.reactions) };
  const speed = landSpeed(actor);
  const movementUsed = setting("trackMovement", true) ? movementSpent(actor, combat) : 0;
  const remainder = movementUsed % speed;
  const movement = movementUsed === 0 ? speed : remainder === 0 ? 0 : speed - remainder;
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
    notes: stored.notes ?? live.notes,
    // actions an activity used this turn already paid for (bundles.mjs)
    bundle: stored.bundle ?? null,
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
    notes: Array.isArray(economy.notes) ? [...economy.notes] : [],
    bundle: storedBundle(economy.bundle)
  };
}

export async function resetCombatEconomy(combatant, combat = combatant?.combat ?? globalThis.game?.combat) {
  if (!combatant?.actor || !canUpdateCombatant(combatant)) return null;
  const limits = actionLimits(combatant.actor);
  const movementStart = Array.from(combatant.token?.movementHistory ?? []).length;
  const economy = { key: economyCycleKey(combat), actions: limits.actions, reactions: limits.reactions, attacks: 0, maxActions: limits.actions, maxReactions: limits.reactions, movementStart, notes: limits.notes, bundle: null };
  // A new turn: the old turn's history goes, and anything still readied is lost.
  await combatant.update({ [`flags.${MODULE_ID}.${FLAG}`]: economy, [`flags.${MODULE_ID}.undoHistory`]: [], [`flags.${MODULE_ID}.held`]: [] });
  return economy;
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
