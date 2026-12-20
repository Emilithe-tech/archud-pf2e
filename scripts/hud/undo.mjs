/**
 * Undo for the HUD's turn. Each record stores the turn economy (actions, reactions, attacks taken for MAP) from before an
 * action or a movement. Undoing restores that economy; for movement it reverts the token's recorded move; for an action
 * it takes back the damage the action's rolls did (PF2e's undoDamage, through the GM for creatures the player doesn't
 * own) and any of its hits still waiting on a creature. Chat cards stay as posted; a reverted damage card is marked so.
 * Deleting an action's chat card gives that action back: the newest entry is undone without its damage, an older one
 * returns its own actions, reaction and MAP step while the entries after it stay.
 */
import { MODULE_ID } from "./constants.mjs";
import { isLeadWindow } from "./windows.mjs";
import { giveBackCast } from "./spells.mjs";
import { damageRolledFor, undoDamage } from "./damage-relay.mjs";
import { bundleEnv } from "./pf2e.mjs";
import { bundleAttacks, bundleSpent, liveBundle, storedBundle, takeCredit } from "./bundles.mjs";
import { canUpdateCombatant, combatantForActor, economySnapshot, getCombatEconomy, isActiveCombatant, movementActionCost, movementDistanceForHistory, movementMode, turnMovementHistory, uncommandCompanion } from "./economy.mjs";

const MAX_HISTORY = 20;

export function getHudUndoHistory(actor, combat = globalThis.game?.combat) {
  const combatant = combatantForActor(actor, combat);
  const history = combatant?.flags?.[MODULE_ID]?.undoHistory;
  const user = globalThis.game?.user;
  return (Array.isArray(history) ? history : [])
    .filter(record => record?.actorId === actor?.id && (user?.isGM || !record.userId || record.userId === user?.id));
}

export function getHudUndoRecord(actor, combat = globalThis.game?.combat) {
  return getHudUndoHistory(actor, combat).at(-1) ?? null;
}

function allHistory(combatant) {
  const history = combatant?.flags?.[MODULE_ID]?.undoHistory;
  return Array.isArray(history) ? history : [];
}

export function actionUndoRecord(actor, action, economyBefore) {
  return {
    version: 1,
    type: "action",
    actionId: String(action?.id ?? ""),
    actionName: String(action?.name ?? "Action"),
    actorId: actor?.id ?? "",
    userId: globalThis.game?.user?.id ?? "",
    economy: economySnapshot(economyBefore),
    createdAt: Date.now()
  };
}

/** Flag changes that append a record to the combatant's undo history. */
export function appendUndoChanges(combatant, record) {
  const history = [...allHistory(combatant), record].slice(-MAX_HISTORY);
  return { [`flags.${MODULE_ID}.undoHistory`]: history };
}

/** Make a completed token move pay for its Strides and become undoable. */
export async function recordHudMovement(token, movement, user, combat = globalThis.game?.combat) {
  const actor = token?.actor;
  const combatant = combatantForActor(actor, combat);
  if (!actor || !combatant || !canUpdateCombatant(combatant) || user?.id !== globalThis.game?.user?.id) return false;
  // Being shoved or dragged on someone else's turn doesn't cost the creature its actions.
  if (!isActiveCombatant(combatant, combat)) return false;
  const movementId = movement?.id ?? token.movementHistory?.at?.(-1)?.movementId;
  if (!movementId || !token.movementHistory?.some?.(waypoint => waypoint.movementId === movementId)) return false;
  const latest = getHudUndoRecord(actor, combat);
  if (latest?.type === "movement" && latest.movementId === movementId) return false;
  const economy = getCombatEconomy(actor, combat);
  if (!economy) return false;
  const history = turnMovementHistory(token, economy.movementStart, economy.movementFrom);
  const first = history.findIndex(waypoint => waypoint.movementId === movementId);
  if (first < 0) return false;
  let additional;
  if (movementMode() === "move") {
    // Each move is a Stride of its own, from where the token stood.
    const own = history.slice(first).filter(waypoint => waypoint.movementId === movementId);
    additional = movementActionCost(movementDistanceForHistory(token, first > 0 ? [history[first - 1], ...own] : own), economy.speed);
  } else {
    // Moves add up: another Stride once the turn's movement passes the Speed.
    const prior = first > 0 ? history.slice(0, first) : [];
    const priorCost = movementActionCost(movementDistanceForHistory(token, prior), economy.speed);
    const totalCost = movementActionCost(movementDistanceForHistory(token, history), economy.speed);
    additional = Math.max(0, totalCost - priorCost);
  }
  const before = economySnapshot(economy, combat);
  // Strides an activity already paid for (Sudden Charge: "Stride twice") come first.
  const env = bundleEnv(actor);
  let [bundle, held] = liveBundle(before.bundle) ? takeCredit(before.bundle, "move", additional, null, env) : [null, 0];
  const paid = additional - held;
  let attacks = before.attacks;
  // Paying for movement the activity doesn't hold ends it; its last Stride leaves it done (kept to show it).
  if (bundle && (paid > 0 || bundleSpent(bundle, env))) { attacks += bundleAttacks(bundle); bundle = paid > 0 ? null : { ...bundle, spent: true }; }
  const next = { ...before, actions: Math.max(0, before.actions - paid), attacks, bundle: storedBundle(bundle) };
  const record = {
    version: 1,
    type: "movement",
    actionName: additional === 1 ? "Stride" : additional > 1 ? `Stride ×${additional}` : "Movement",
    partOf: held ? before.bundle.name : "",
    actorId: actor.id,
    userId: user.id,
    tokenUuid: token.uuid ?? "",
    movementId,
    actionCost: paid,
    economy: before,
    createdAt: Date.now()
  };
  await combatant.update({ [`flags.${MODULE_ID}.economy`]: next, ...appendUndoChanges(combatant, record) });
  return true;
}

/** The damage an undone action's rolls did: rolled from its own roll on (or from when it was taken), from its item. */
async function undoRecordDamage(actor, record) {
  const roll = record.messageId ? globalThis.game?.messages?.get?.(record.messageId) : null;
  const since = Number(roll?.timestamp) || Number(record.createdAt) || 0;
  const damage = since ? damageRolledFor(actor, { since, origin: record.origin ?? "" }) : [];
  if (!damage.length) return [];
  try {
    return await undoDamage(damage.map(message => message.id));
  } catch (error) {
    console.error(`${MODULE_ID} | Couldn't take back the undone action's damage`, error);
    return [];
  }
}

async function resolveToken(uuid, fallback) {
  if (!uuid) return fallback ?? null;
  const resolved = globalThis.fromUuidSync?.(uuid) ?? await globalThis.fromUuid?.(uuid);
  return resolved ?? fallback ?? null;
}

export async function undoLastHudAction(actor, combat = globalThis.game?.combat) {
  const combatant = combatantForActor(actor, combat);
  const visible = getHudUndoHistory(actor, combat);
  const record = visible.at(-1) ?? null;
  if (!combatant || !record || !canUpdateCombatant(combatant)) return { success: false, reason: "There is nothing to undo this turn." };
  const remaining = allHistory(combatant).filter(entry => entry !== record);
  try {
    if (record.type === "movement") {
      const token = await resolveToken(record.tokenUuid, combatant.token);
      if (!token?.revertRecordedMovement || !await token.revertRecordedMovement(record.movementId)) {
        return { success: false, reason: "That movement can no longer be undone." };
      }
    }
    const changes = { [`flags.${MODULE_ID}.undoHistory`]: remaining };
    if (record.economy) changes[`flags.${MODULE_ID}.economy`] = { ...record.economy };
    await combatant.update(changes);
    const itemId = String(record.actionId ?? "").startsWith("item:") ? record.actionId.slice(5) : "";
    if (itemId && actor?.flags?.[MODULE_ID]?.recharge?.[itemId] && actor.isOwner) await actor.unsetFlag(MODULE_ID, `recharge.${itemId}`);
    const reverted = record.type === "action" ? await undoRecordDamage(actor, record) : [];
    if (record.cast) await giveBackCast(combatant.actor ?? actor, record.cast);
    await takeBackCommand(record);
    return { success: true, actionName: record.actionName, type: record.type, remaining: remaining.length, reverted };
  } catch (error) {
    console.error(`${MODULE_ID} | Could not undo the last HUD action`, error);
    return { success: false, reason: "The last action could not be undone.", error };
  }
}

const count = value => Math.max(0, Math.floor(Number(value) || 0));

/** A Command given back takes the minion's commanded actions with it. */
async function takeBackCommand(record) {
  if (!record?.command) return;
  const companion = globalThis.fromUuidSync?.(record.command) ?? null;
  try {
    if (companion) await uncommandCompanion(companion);
  } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't take back the command`, error);
  }
}

/** Whether this window gives back an action whose card was deleted: the active GM's leading window, else the action's user's. */
export function restoresHere(record, combatant, { game = globalThis.game, lead = isLeadWindow } = {}) {
  const gm = game?.users?.activeGM ?? null;
  if (gm) return gm.id === game.user?.id && lead();
  return Boolean(record?.userId && record.userId === game?.user?.id && canUpdateCombatant(combatant)) && lead();
}

/** The combatant and history entry a chat card belongs to. */
function entryForMessage(messageId, combats) {
  for (const combat of combats ?? []) {
    for (const combatant of combat?.combatants ?? []) {
      const record = allHistory(combatant).find(entry => entry?.type === "action" && entry.messageId === messageId);
      if (record) return { combatant, record };
    }
  }
  return null;
}

/**
 * Give back the action whose chat card was deleted. The newest entry goes back to the economy from before it; an older
 * one returns what it spent (actions or reaction, and its MAP step), and the entries after it are moved by the same
 * amount so undoing them later stays right. Damage the action did is left as it is. Clearing the whole log changes nothing.
 */
export async function restoreDeletedAction(message, options = {}, { combats = globalThis.game?.combats ?? [], game = globalThis.game, lead = isLeadWindow } = {}) {
  if (!message?.id || options?.deleteAll) return null;
  const found = entryForMessage(message.id, combats);
  if (!found || !restoresHere(found.record, found.combatant, { game, lead })) return null;
  return giveBack(found.combatant, found.record);
}

/**
 * An ability switched back off on the turn it was switched on (Stoke the Flames) gives back the actions switching it on
 * spent, as a deleted chat card does.
 */
export async function refundToggle(actor, key, combat = globalThis.game?.combat) {
  const combatant = combatantForActor(actor, combat);
  if (!key || !combatant || !canUpdateCombatant(combatant)) return null;
  const record = allHistory(combatant).findLast(entry => entry?.type === "action" && entry.toggle === key);
  return record ? giveBack(combatant, record) : null;
}

/** Give back what one history entry spent; see restoreDeletedAction. */
async function giveBack(combatant, record) {
  const history = allHistory(combatant);
  const index = history.indexOf(record);
  const current = combatant.flags?.[MODULE_ID]?.economy ?? null;
  let economy;
  let remaining;
  if (index === history.length - 1) {
    economy = record.economy ? { ...record.economy } : current;
    remaining = history.slice(0, index);
  } else {
    const after = history[index + 1]?.economy ?? null;
    const actions = count(record.spent?.actions);
    const reactions = record.spent?.reaction ? 1 : 0;
    const attacks = after && record.economy ? Math.max(0, count(after.attacks) - count(record.economy.attacks)) : record.attack ? 1 : 0;
    const shift = state => {
      if (!state) return state;
      const most = count(state.maxActions) || Infinity;
      const mostReactions = count(state.maxReactions) || Infinity;
      return { ...state, actions: Math.min(most, count(state.actions) + actions), reactions: Math.min(mostReactions, count(state.reactions) + reactions), attacks: Math.max(0, count(state.attacks) - attacks) };
    };
    economy = shift(current);
    remaining = history.filter(entry => entry !== record).map((entry, at) => (at >= index ? { ...entry, economy: shift(entry.economy) } : entry));
  }
  const changes = { [`flags.${MODULE_ID}.undoHistory`]: remaining };
  if (economy) changes[`flags.${MODULE_ID}.economy`] = economy;
  await combatant.update(changes);
  const actor = combatant.actor;
  const itemId = String(record.actionId ?? "").startsWith("item:") ? record.actionId.slice(5) : "";
  if (itemId && actor?.flags?.[MODULE_ID]?.recharge?.[itemId] && actor.isOwner) await actor.unsetFlag(MODULE_ID, `recharge.${itemId}`);
  await takeBackCommand(record);
  return { actionName: record.actionName, actorId: record.actorId, newest: index === history.length - 1 };
}

export function registerDeletedActions() {
  Hooks.on("deleteChatMessage", (message, options) => {
    restoreDeletedAction(message, options).catch(error => console.error(`${MODULE_ID} | Couldn't give back the action of a deleted chat card`, error));
  });
}

/** Rewind newest-first through the selected entry. */
export async function undoHudActionsThrough(actor, historyIndex, combat = globalThis.game?.combat) {
  const history = getHudUndoHistory(actor, combat);
  const targetIndex = Math.floor(Number(historyIndex));
  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= history.length) {
    return { success: false, reason: "That history entry is no longer available." };
  }
  const selected = history[targetIndex];
  const undone = [];
  const reverted = new Set();
  for (let index = history.length - 1; index >= targetIndex; index -= 1) {
    const result = await undoLastHudAction(actor, combat);
    if (!result.success) {
      return { ...result, partial: undone.length > 0, undone, reverted: [...reverted], reason: undone.length ? `${result.reason} ${undone.length} newer entries were already undone.` : result.reason };
    }
    undone.push(result.actionName);
    for (const name of result.reverted ?? []) reverted.add(name);
  }
  return { success: true, actionName: selected.actionName, count: undone.length, undone, reverted: [...reverted], remaining: targetIndex };
}
