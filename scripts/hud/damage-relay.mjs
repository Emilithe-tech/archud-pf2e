/**
 * Apply damage for players. A player may change only the creatures they own, so the Apply buttons of a creature they
 * don't own ask the active GM: the GM's leading window applies the damage message's roll, as PF2e's chat card buttons
 * do, and answers. A GM, or a player applying to their own creature, applies it straight away. Taking damage back when
 * its action is undone goes the same way.
 */
import { MODULE_ID } from "./constants.mjs";
import { isLeadWindow } from "./windows.mjs";

const SOCKET = `module.${MODULE_ID}`;
const WAIT = 15_000;
const waiting = new Map(); // request id -> settle(answer)

const token = id => globalThis.canvas?.tokens?.get?.(id) ?? null;

/**
 * Take one entry out of a list kept in a creature's flags. Foundry doesn't tell the open windows about a single entry
 * deleted from an unlinked token's flags, so there the entry is emptied instead; an empty entry counts as gone.
 */
export const dropEntry = (actor, list, id) => (actor.isToken ? actor.setFlag(MODULE_ID, `${list}.${id}`, null) : actor.unsetFlag(MODULE_ID, `${list}.${id}`));

/** Whether this user owns the creature on this token (a GM owns them all). */
export function ownsTarget(tokenId, { user = globalThis.game?.user } = {}) {
  if (!tokenId) return false;
  if (user?.isGM) return true;
  return Boolean(token(tokenId)?.actor?.isOwner);
}

/** Whether this user can apply damage to this token: their own creature, or any creature while a GM is here to apply it. */
export function canApplyTo(tokenId, { user = globalThis.game?.user, users = globalThis.game?.users } = {}) {
  if (!tokenId) return false;
  if (user?.isGM) return true;
  const actor = token(tokenId)?.actor;
  if (!actor) return false;
  return Boolean(actor.isOwner || users?.activeGM);
}

/** The apply buttons a damage card shows: the whole roll, half of it, double. */
export const APPLY_KINDS = Object.freeze([
  { kind: "full", multiplier: 1, label: "PF2E.DamageButton.FullShort", tip: "PF2E.DamageButton.FullContext", icon: "fa-solid fa-heart-crack" },
  { kind: "half", multiplier: 0.5, label: "PF2E.DamageButton.HalfShort", tip: "PF2E.DamageButton.HalfContext", icon: "fa-solid fa-heart-crack" },
  { kind: "double", multiplier: 2, label: "PF2E.DamageButton.DoubleShort", tip: "PF2E.DamageButton.DoubleContext", img: "systems/pf2e/icons/damage/double.svg" }
]);

/** The damage a button applies: the whole roll, a share of it (Half, Double), or healing (−1). */
export function damageFor(roll, multiplier) {
  if (multiplier < 0) return Math.trunc(multiplier * roll.total);
  return multiplier === 1 ? roll : roll.alter(multiplier, 0);
}

/**
 * Apply a roll to a token's creature with PF2e's own applyDamage (resistances, weaknesses, Shield Block). `sourceId` is
 * the damage message the roll came from: the "damage taken" message PF2e posts for it carries that id
 * (flags.archud-pf2e.source), so the hit waiting on the creature (incoming.mjs) is the one that clears.
 */
export async function applyRoll({ roll, tokenDocument, multiplier = 1, item = null, shieldBlock = false, sourceId = null }) {
  const actor = tokenDocument?.actor;
  if (!actor || !roll) return false;
  const hooks = globalThis.Hooks;
  let hookId = null;
  if (sourceId && typeof hooks?.on === "function" && typeof hooks?.off === "function") {
    hookId = hooks.on("preCreateChatMessage", document => {
      if (document?.flags?.pf2e?.context?.type !== "damage-taken") return;
      if (document.speaker?.token && document.speaker.token !== tokenDocument.id) return;
      document.updateSource?.({ [`flags.${MODULE_ID}.source`]: sourceId });
      hooks.off("preCreateChatMessage", hookId);
      hookId = null;
    });
  }
  try {
    await actor.applyDamage({
      damage: damageFor(roll, multiplier), token: tokenDocument, item,
      shieldBlockRequest: Boolean(shieldBlock) && multiplier > 0, rollOptions: new Set(roll.options?.rollOptions ?? [])
    });
  } finally {
    if (hookId !== null) hooks.off("preCreateChatMessage", hookId);
  }
  return true;
}

/**
 * A player asks the GM to apply a damage message to a creature. Resolves true once the GM has applied it, false if no
 * GM is here, the GM couldn't, or no answer came.
 */
export function requestApply({ messageId, tokenId, multiplier = 1, shieldBlock = false }) {
  const game = globalThis.game;
  const target = token(tokenId);
  if (!game?.socket || !game.users?.activeGM || !messageId || !target) return Promise.resolve(false);
  const id = globalThis.foundry?.utils?.randomID?.(16) ?? Math.random().toString(36).slice(2, 18);
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiting.delete(id); resolve(false); }, WAIT);
    waiting.set(id, ok => { clearTimeout(timer); waiting.delete(id); resolve(Boolean(ok)); });
    game.socket.emit(SOCKET, {
      type: "applyDamage", id, user: game.user.id, messageId, multiplier: Number(multiplier) || 1, shieldBlock: Boolean(shieldBlock),
      sceneId: target.document?.parent?.id ?? globalThis.canvas?.scene?.id ?? null, tokenId
    });
  });
}

/** Whether this player may have the GM apply this message: they rolled it, or they own the creature that did. */
export function mayRequest(message, user) {
  if (!message || !user) return false;
  if ((message.author?.id ?? message.user?.id) === user.id) return true;
  return Boolean(message.actor?.testUserPermission?.(user, "OWNER"));
}

/* ---------- taking damage back when its action is undone ---------- */

const listOf = messages => messages?.contents ?? [...(messages?.values?.() ?? [])];
const stamp = message => Number(message?.timestamp) || 0;
const lastPart = ref => String(ref ?? "").split(".").at(-1);

function sameActor(message, actor) {
  const speaker = message?.actor ?? null;
  if (speaker && actor) return speaker === actor || (Boolean(speaker.uuid) && speaker.uuid === actor.uuid);
  return Boolean(actor?.id) && message?.speaker?.actor === actor.id;
}

/**
 * The damage a creature rolled for an action: damage rolls it made from the action's own roll on (or from when the
 * action was taken), from the same item when the action has one.
 */
export function damageRolledFor(actor, { since = 0, origin = "", messages = globalThis.game?.messages } = {}) {
  return listOf(messages).filter(message => message?.flags?.pf2e?.context?.type === "damage-roll" && stamp(message) >= since
    && sameActor(message, actor) && (!origin || !message.flags.pf2e.origin?.uuid || message.flags.pf2e.origin.uuid === origin));
}

/** Whether a damage-taken message is about the creature a damage roll hit. */
function hitBy(damage, taken) {
  const target = damage?.flags?.pf2e?.context?.target ?? {};
  const applied = taken?.flags?.pf2e?.appliedDamage ?? {};
  return (Boolean(target.actor) && applied.uuid === target.actor) || (Boolean(target.token) && taken?.speaker?.token === lastPart(target.token));
}

/**
 * PF2e's "damage taken" messages that came from these damage rolls and haven't been reverted: those the HUD applied
 * name their roll (flags.archud-pf2e.source); one from PF2e's own buttons is matched by item, creature and time.
 */
export function damageTakenFrom(damage, messages = globalThis.game?.messages) {
  const ids = new Set(damage.map(message => message.id));
  return listOf(messages).filter(taken => {
    if (taken?.flags?.pf2e?.context?.type !== "damage-taken") return false;
    const applied = taken.flags.pf2e.appliedDamage;
    if (!applied || applied.isReverted) return false;
    const source = taken.flags?.[MODULE_ID]?.source;
    if (source) return ids.has(source);
    const origin = taken.flags?.pf2e?.origin?.uuid;
    return Boolean(origin) && damage.some(message => message.flags?.pf2e?.origin?.uuid === origin && stamp(taken) >= stamp(message) && hitBy(message, taken));
  });
}

/** PF2e's damage-taken card once reverted: its lines struck through and no Revert button, as PF2e's own button leaves it. */
function revertedContent(content) {
  if (typeof globalThis.document?.createElement !== "function") return null;
  const box = globalThis.document.createElement("div");
  box.innerHTML = content ?? "";
  box.querySelector("span.statements")?.classList.add("reverted");
  box.querySelector("button[data-action=revertDamage]")?.remove();
  return box.innerHTML;
}

const UNDO_WAIT = 2_000;

/**
 * PF2e's undoDamage returns before its update has been made, so a second one on the same creature would start from the
 * Hit Points before the first. This waits for that update.
 */
async function undoAndWait(creature, applied) {
  const hooks = globalThis.Hooks;
  if (typeof hooks?.on !== "function" || (!applied.updates?.length && !applied.shield)) return creature.undoDamage(applied);
  let finish;
  const updated = new Promise(resolve => { finish = resolve; });
  const hookId = hooks.on("updateActor", (actor, _changes, options) => { if (options?.damageUndo && actor?.uuid === creature.uuid) finish(); });
  const timer = setTimeout(finish, UNDO_WAIT);
  try {
    await creature.undoDamage(applied);
    await updated;
  } finally {
    clearTimeout(timer);
    hooks.off("updateActor", hookId);
  }
}

const canChange = (document, user) => Boolean(user?.isGM || document?.canUserModify?.(user, "update") || document?.isOwner);

/**
 * Take back damage rolled for an undone action: PF2e's undoDamage on each creature it was applied to (Hit Points,
 * shield, persistent damage), its card marked reverted, and any hit still waiting on a creature (incoming.mjs) taken off.
 * Only what this user may change; returns the creatures' names and whether anything was left for the GM.
 */
export async function revertDamage(ids, { messages = globalThis.game?.messages, user = globalThis.game?.user } = {}) {
  const damage = ids.map(id => messages?.get?.(id)).filter(Boolean);
  const names = [];
  let left = false;
  for (const message of damage) {
    const ref = message.flags?.pf2e?.context?.target ?? {};
    const hit = globalThis.fromUuidSync?.(ref.token ?? "")?.actor ?? globalThis.fromUuidSync?.(ref.actor ?? "") ?? null;
    if (!hit?.flags?.[MODULE_ID]?.incoming?.[message.id]) continue;
    if (hit.isOwner) await dropEntry(hit, "incoming", message.id);
    else left = true;
  }
  for (const taken of damageTakenFrom(damage, messages)) {
    const applied = taken.flags.pf2e.appliedDamage;
    const creature = globalThis.fromUuidSync?.(applied.uuid) ?? null;
    if (typeof creature?.undoDamage !== "function") continue;
    if (!creature.isOwner || !canChange(taken, user)) { left = true; continue; }
    await undoAndWait(creature, applied);
    const content = revertedContent(taken.content);
    await taken.update({ [`flags.pf2e.appliedDamage.isReverted`]: true, ...(content === null ? {} : { content }) });
    if (!names.includes(creature.name)) names.push(creature.name);
  }
  return { names, left };
}

/**
 * Take back an undone action's damage: this window does what it may; the rest (a creature or card the player can't
 * change) goes to the GM. Resolves to the names of the creatures whose damage was taken back.
 */
export async function undoDamage(ids) {
  const game = globalThis.game;
  if (!ids?.length) return [];
  const own = await revertDamage(ids);
  if (!own.left || game?.user?.isGM || !game?.socket || !game.users?.activeGM) return own.names;
  const id = globalThis.foundry?.utils?.randomID?.(16) ?? Math.random().toString(36).slice(2, 18);
  const more = await new Promise(resolve => {
    const timer = setTimeout(() => { waiting.delete(id); resolve([]); }, WAIT);
    waiting.set(id, names => { clearTimeout(timer); waiting.delete(id); resolve(Array.isArray(names) ? names : []); });
    game.socket.emit(SOCKET, { type: "revertDamage", id, user: game.user.id, ids });
  });
  return [...new Set([...own.names, ...more])];
}

/** The GM's side: the active GM's leading window applies a player's request and answers it. */
export async function hearDamageRequest(data, { game = globalThis.game, lead = isLeadWindow } = {}) {
  if (data?.type === "applyDamageDone" || data?.type === "revertDamageDone") {
    if (data.user === game?.user?.id) waiting.get(data.id)?.(data.type === "revertDamageDone" ? data.names : data.ok);
    return;
  }
  if (!game?.user?.isGM || game.users?.activeGM?.id !== game.user.id || !lead()) return;
  if (data?.type === "revertDamage") {
    const answer = names => game.socket?.emit(SOCKET, { type: "revertDamageDone", id: data.id, user: data.user, names });
    try {
      const user = game.users.get(data.user);
      const ids = (Array.isArray(data.ids) ? data.ids : []).filter(id => mayRequest(game.messages?.get(id), user));
      answer(ids.length ? (await revertDamage(ids, { messages: game.messages, user: game.user })).names : []);
    } catch (error) {
      console.error(`${MODULE_ID} | Couldn't take back a player's damage`, error);
      answer([]);
    }
    return;
  }
  if (data?.type !== "applyDamage") return;
  const answer = ok => game.socket?.emit(SOCKET, { type: "applyDamageDone", id: data.id, user: data.user, ok: Boolean(ok) });
  try {
    const user = game.users.get(data.user);
    const message = game.messages?.get(data.messageId);
    const roll = message?.rolls?.[0] ?? null;
    const tokenDocument = game.scenes?.get(data.sceneId)?.tokens?.get(data.tokenId) ?? null;
    if (!user || !roll || !tokenDocument?.actor || !mayRequest(message, user)) return answer(false);
    const multiplier = Number(data.multiplier);
    if (![1, 0.5, 2, -1].includes(multiplier)) return answer(false);
    answer(await applyRoll({ roll, tokenDocument, multiplier, item: message.item ?? null, shieldBlock: data.shieldBlock, sourceId: message.id }));
  } catch (error) {
    console.error(`${MODULE_ID} | Couldn't apply a player's damage`, error);
    answer(false);
  }
}

export function registerDamageRelay() {
  globalThis.game?.socket?.on?.(SOCKET, data => { hearDamageRequest(data); });
}
