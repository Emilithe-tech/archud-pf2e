/**
 * Roll saves: every creature a spell hit rolls its own save, with its own modifiers. The GM's window rolls them; a player
 * rolls those of the creatures they own and asks the active GM's leading window for the rest. Player characters are left
 * to their players, and a creature that has a result keeps it.
 */
import { MODULE_ID } from "./constants.mjs";
import { rollTargetSave, spellAtRank } from "./outcomes.mjs";
import { isLeadWindow } from "./windows.mjs";

const SOCKET = `module.${MODULE_ID}`;
const WAIT = 60_000;
const MOST = 60;
const waiting = new Map(); // request id -> settle(answer)

/** Whether the spell's other half reaches this creature instead of its save (Heal on the living, Harm on the undead). */
export function healedBy(spell, actor) {
  const kinds = Object.values(spell?.system?.damage ?? {}).flatMap(entry => [...(entry?.kinds ?? [])]);
  if (!kinds.includes("healing")) return false;
  const traits = spell.system?.traits?.value ?? [];
  return actor?.modeOfBeing === (traits.includes("void") ? "undead" : "living");
}

/** The tokens whose save the Roll saves button rolls: no result yet, not a player's (unless this player's own). */
export function savesToRoll(tokens, results, spell, { user = globalThis.game?.user, users = globalThis.game?.users } = {}) {
  return tokens.filter(token => {
    const actor = token.actor;
    if (!actor?.saves || results?.[token.id] || healedBy(spell, actor)) return false;
    if (actor.hasPlayerOwner) return !user?.isGM && Boolean(actor.isOwner);
    return Boolean(actor.isOwner || users?.activeGM);
  });
}

async function rollEach(tokens, { spell, saveType, dc, origin }) {
  let rolled = 0;
  for (const token of tokens) if (await rollTargetSave(token, saveType, dc, { spell, origin })) rolled += 1;
  return rolled;
}

/** The spell as it was cast, with its save and DC; null when it has none. */
function castOf(actor, { entryId, spellId, overlay = null }) {
  const base = actor?.spellcasting?.collections?.get?.(entryId)?.get?.(spellId) ?? actor?.items?.get?.(spellId) ?? null;
  const spell = base ? spellAtRank(base, null, overlay) : null;
  const saveType = spell?.system?.defense?.save?.statistic;
  const dc = Number(actor?.spellcasting?.get?.(entryId)?.statistic?.dc?.value);
  return saveType && Number.isFinite(dc) ? { spell, saveType, dc, origin: actor } : null;
}

/** Roll the saves of these tokens against a spell `actor` cast. Resolves false when the GM's share got no answer. */
export async function rollSaves(actor, tokens, cast) {
  const own = tokens.filter(token => token.actor?.isOwner);
  const rest = tokens.filter(token => !token.actor?.isOwner);
  const details = castOf(actor, cast);
  if (own.length && details) await rollEach(own, details);
  return rest.length ? requestSaves(actor, rest, cast) : Boolean(details);
}

function requestSaves(actor, tokens, { entryId, spellId, overlay = null }) {
  const game = globalThis.game;
  if (!game?.socket || !game.users?.activeGM) return Promise.resolve(false);
  const id = globalThis.foundry?.utils?.randomID?.(16) ?? Math.random().toString(36).slice(2, 18);
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiting.delete(id); resolve(false); }, WAIT);
    waiting.set(id, ok => { clearTimeout(timer); waiting.delete(id); resolve(Boolean(ok)); });
    game.socket.emit(SOCKET, {
      type: "rollSaves", id, user: game.user.id, actor: actor.uuid, entryId, spellId, overlay,
      sceneId: globalThis.canvas?.scene?.id ?? null, tokenIds: tokens.map(token => token.id)
    });
  });
}

/** The GM's side: the active GM's leading window rolls the saves a player asked for, for a spell of a creature they own. */
export async function hearSavesRequest(data, { game = globalThis.game, lead = isLeadWindow } = {}) {
  if (data?.type === "rollSavesDone") {
    if (data.user === game?.user?.id) waiting.get(data.id)?.(data.ok);
    return;
  }
  if (data?.type !== "rollSaves" || !game?.user?.isGM || game.users?.activeGM?.id !== game.user.id || !lead()) return;
  const answer = ok => game.socket?.emit(SOCKET, { type: "rollSavesDone", id: data.id, user: data.user, ok: Boolean(ok) });
  try {
    const user = game.users.get(data.user);
    const actor = globalThis.fromUuidSync?.(data.actor ?? "") ?? null;
    if (!user || !actor?.testUserPermission?.(user, "OWNER")) return answer(false);
    const details = castOf(actor, data);
    const placed = game.scenes?.get(data.sceneId)?.tokens;
    const tokens = (Array.isArray(data.tokenIds) ? data.tokenIds : []).slice(0, MOST).map(id => placed?.get(id))
      .filter(token => token?.actor && !token.actor.hasPlayerOwner);
    if (!details || !tokens.length) return answer(false);
    answer(await rollEach(tokens, details));
  } catch (error) {
    console.error(`${MODULE_ID} | Couldn't roll the saves a player asked for`, error);
    answer(false);
  }
}

export function registerAreaSaves() {
  globalThis.game?.socket?.on?.(SOCKET, data => { hearSavesRequest(data); });
}
