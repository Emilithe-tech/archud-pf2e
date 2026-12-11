/**
 * Apply damage for players. A player may change only the creatures they own, so the Apply buttons of a creature they
 * don't own ask the active GM: the GM's leading window applies the damage message's roll, as PF2e's chat card buttons
 * do, and answers. A GM, or a player applying to their own creature, applies it straight away.
 */
import { MODULE_ID } from "./constants.mjs";
import { isLeadWindow } from "./windows.mjs";

const SOCKET = `module.${MODULE_ID}`;
const WAIT = 15_000;
const waiting = new Map(); // request id -> settle(ok)

const token = id => globalThis.canvas?.tokens?.get?.(id) ?? null;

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

/** The GM's side: the active GM's leading window applies a player's request and answers it. */
export async function hearDamageRequest(data, { game = globalThis.game, lead = isLeadWindow } = {}) {
  if (data?.type === "applyDamageDone") {
    if (data.user === game?.user?.id) waiting.get(data.id)?.(data.ok);
    return;
  }
  if (data?.type !== "applyDamage" || !game?.user?.isGM || game.users?.activeGM?.id !== game.user.id || !lead()) return;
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
