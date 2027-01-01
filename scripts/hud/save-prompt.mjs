/**
 * Ask players for saves: a spell cast from the HUD puts a save in front of the players whose creatures have to make it.
 * The cast's chat card carries what was asked (flags.archud-pf2e.saves) and every window works out its own rows from
 * there, so a save still waits after a reload and goes when anyone rolls it or the card is deleted. A card its readers
 * can't see is sent to them over the module socket as well. Rows are their own panel, whether or not the HUD is open.
 */
import { MODULE_ID, setting } from "./constants.mjs";
import { healedBy } from "./area-saves.mjs";
import { resultsVisible } from "./chat.mjs";
import { afterDice } from "./fly-text.mjs";
import { rollTargetSave, saveDegree, spellAtRank } from "./outcomes.mjs";
import { applyCurrentTheme } from "./themes.mjs";

const SOCKET = `module.${MODULE_ID}`;
const ID = "archud-saves";
const KEEP = 10 * 60_000; // how old a card may be and still ask after a reload
const SHOWN = 8_000; // how long a result stays
const SAVES = new Set(["fortitude", "reflex", "will"]);

const asks = new Map(); // chat card id -> { ask, after }
const results = new Map(); // row key -> { degree } (null until the dice land)
const closed = new Set(readClosed()); // row keys rolled and shown, or dismissed; kept over a reload
const rolling = new Set();

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]);
const messages = () => [...(globalThis.game?.messages?.contents ?? [])];
const keyOf = (id, uuid) => `${id}|${uuid}`;

function readClosed() {
  try { return JSON.parse(globalThis.sessionStorage?.getItem(ID) ?? "[]"); } catch { return []; }
}

function close(key) {
  closed.add(key);
  try { globalThis.sessionStorage?.setItem(ID, JSON.stringify([...closed].slice(-100))); } catch { /* storage off: until the reload */ }
}

const asking = () => setting("promptSaves", false) === true;

/** The players asked for a creature's save: whoever plays it as their character, else every player here who owns it. */
export function playersOf(actor, users = globalThis.game?.users) {
  const here = Array.from(users?.contents ?? users?.values?.() ?? []).filter(user => user.active && !user.isGM);
  const own = here.filter(user => user.character && user.character.id === actor?.id);
  return own.length ? own : here.filter(user => actor?.testUserPermission?.(user, "OWNER"));
}

/* ---------- the caster's side ---------- */

/** What a cast asks for, or null: a save the spell calls for as it's cast, of creatures players own. */
export function askFor(actor, entry, spell, rank, overlay, tokens) {
  const save = spell?.system?.defense?.save?.statistic;
  const dc = Number(entry?.statistic?.dc?.value);
  // a spell attack's save waits on whether the attack hits
  if (!asking() || !SAVES.has(save) || !Number.isFinite(dc) || spell.system.traits?.value?.includes("attack")) return null;
  const uuids = tokens.filter(token => token?.actor?.hasPlayerOwner && token.actor.saves && !healedBy(spell, token.actor))
    .map(token => (token.document ?? token).uuid).filter(Boolean);
  return uuids.length ? { spell: spell.uuid, name: spell.name, overlay: overlay || "", rank, save, dc, origin: actor.uuid, tokens: uuids } : null;
}

/** Put the ask on the chat card this window's next cast makes. Returns the function that stops listening. */
export function tagCast(ask) {
  const hooks = globalThis.Hooks;
  if (!ask || typeof hooks?.on !== "function" || typeof hooks?.off !== "function") return () => {};
  const on = new Map();
  const stop = () => { for (const [name, id] of on) hooks.off(name, id); on.clear(); };
  on.set("preCreateChatMessage", hooks.on("preCreateChatMessage", message => {
    const flags = message?.flags?.pf2e;
    if (!flags?.casting || flags.origin?.type !== "spell" || (flags.context && flags.context.type !== "spell-cast")) return;
    message.updateSource?.({ [`flags.${MODULE_ID}.saves`]: ask });
    hooks.off("preCreateChatMessage", on.get("preCreateChatMessage"));
    on.delete("preCreateChatMessage");
  }));
  on.set("createChatMessage", hooks.on("createChatMessage", message => {
    if (!message?.isAuthor || !message.flags?.[MODULE_ID]?.saves) return;
    stop();
    if (message.whisper?.length || message.blind) globalThis.game?.socket?.emit?.(SOCKET, { type: "askSaves", id: message.id, ask: { ...ask, name: "" } });
  }));
  return stop;
}

/* ---------- the player's side ---------- */

const tokenOf = uuid => { try { return globalThis.fromUuidSync?.(uuid) ?? null; } catch { return null; } };

/** The spell as it was cast, from its card; from the caster's spells when the card isn't here. */
function spellOf(id, ask) {
  const item = globalThis.game?.messages?.get?.(id)?.item;
  if (item?.type === "spell") return item;
  const spell = tokenOf(ask.spell);
  return spell ? spellAtRank(spell, ask.rank, ask.overlay) : null;
}

/** This player's rows, oldest first. Each save rolled answers the oldest row it fits. */
export function saveRows() {
  const user = globalThis.game?.user;
  if (!user || user.isGM || !asking()) return [];
  const chat = messages();
  const used = new Set();
  const rows = [];
  for (const [id, { ask, after }] of asks) {
    const since = chat.slice(chat.findIndex(message => message.id === after) + 1);
    const spell = spellOf(id, ask);
    for (const uuid of ask.tokens) {
      const token = tokenOf(uuid);
      if (!token?.actor) continue;
      const answer = since.find(message => !used.has(message.id) && saveDegree(message, spell ?? { name: ask.name }, token));
      if (answer) used.add(answer.id);
      const key = keyOf(id, uuid);
      if (closed.has(key) || (!results.has(key) && !playersOf(token.actor).some(player => player.id === user.id))) continue;
      rows.push({ key, id, ask, token, spell, answer, degree: answer ? saveDegree(answer, spell ?? { name: ask.name }, token) : null });
    }
  }
  return rows;
}

function rowMarkup(row) {
  const card = globalThis.game.messages?.get?.(row.id);
  const name = card && card.visible === false ? "" : row.ask.name;
  const dc = globalThis.game.pf2e?.settings?.metagame?.dcs ? row.ask.dc : null;
  const against = name && dc ? F("ARCHUD.ActionHud.PF2e.SaveAgainst", { name, dc }) : name || (dc ? `DC ${dc}` : "");
  const save = L(`ARCHUD.Explore.Save.${row.ask.save}`);
  const degree = results.get(row.key)?.degree;
  const act = degree ? `<b class="sv-deg ${degree}">${escape(L(`ARCHUD.ActionHud.PF2e.Result.Save.${degree}`))}</b>`
    : `<button type="button" class="sv-roll" data-save-roll="${escape(row.key)}"${row.answer || rolling.has(row.key) ? " disabled" : ""}><i class="fa-solid fa-dice-d20"></i>${escape(F("ARCHUD.ActionHud.PF2e.RollSave", { save }))}</button>`;
  return `<div class="sv-row"><img src="${escape(row.token.actor.img ?? row.token.texture?.src)}" alt=""><span class="sv-who"><strong>${escape(row.token.name)}</strong>${against ? `<small>${escape(against)}</small>` : ""}</span>${act}<button type="button" class="sv-x" data-save-close="${escape(row.key)}" aria-label="${escape(L("ARCHUD.ActionHud.PF2e.DismissSave"))}"><i class="fa-solid fa-xmark"></i></button></div>`;
}

/** Show, refresh or remove the panel. */
export function syncSavePrompt(doc = globalThis.document) {
  let rows = saveRows();
  for (const row of rows) if (row.answer && !results.has(row.key)) void showResult(row);
  rows = rows.filter(row => !closed.has(row.key));
  let element = doc?.getElementById?.(ID);
  if (!rows.length) { element?.remove(); return; }
  if (!element) {
    element = doc.createElement("aside");
    element.id = ID;
    element.setAttribute("aria-live", "polite");
    element.addEventListener("click", onClick);
    doc.body.append(element);
  }
  applyCurrentTheme(element, rows[0].token.actor);
  const markup = rows.map(rowMarkup).join("");
  if (element.dataset.rows !== markup) { element.dataset.rows = markup; element.innerHTML = markup; }
}

/** The result once the dice land, for a while; nothing when this player may not see it. */
async function showResult({ key, answer, degree }) {
  results.set(key, { degree: null });
  await afterDice(answer);
  if (!resultsVisible(answer) || answer.blind) close(key);
  else {
    results.set(key, { degree });
    setTimeout(() => { close(key); syncSavePrompt(); }, SHOWN);
  }
  syncSavePrompt();
}

async function onClick(event) {
  const dismissed = event.target?.closest?.("[data-save-close]")?.dataset.saveClose;
  if (dismissed) { close(dismissed); return syncSavePrompt(); }
  const key = event.target?.closest?.("[data-save-roll]")?.dataset.saveRoll;
  const row = key && !rolling.has(key) ? saveRows().find(entry => entry.key === key) : null;
  if (!row || row.answer) return;
  rolling.add(key);
  syncSavePrompt();
  try {
    await rollTargetSave(row.token, row.ask.save, row.ask.dc, { spell: row.spell, origin: tokenOf(row.ask.origin) });
  } finally {
    rolling.delete(key);
    syncSavePrompt();
  }
}

/** Keep what a card asked for. Rolls made after `after` (the card, or the last message before it came) can answer it. */
export function hearAsk(id, ask, after = id) {
  if (!id || asks.has(id) || !SAVES.has(ask?.save) || !Array.isArray(ask.tokens)) return false;
  asks.set(id, { ask, after });
  return true;
}

export function registerSavePrompt() {
  const hooks = globalThis.Hooks;
  const recent = Date.now() - KEEP;
  for (const message of messages()) if (Number(message.timestamp) > recent) hearAsk(message.id, message.flags?.[MODULE_ID]?.saves);
  // rolled before this window opened
  for (const row of saveRows()) if (row.answer) close(row.key);
  hooks.on("createChatMessage", message => { hearAsk(message.id, message.flags?.[MODULE_ID]?.saves); if (asks.size) syncSavePrompt(); });
  hooks.on("deleteChatMessage", message => { if (asks.size) { asks.delete(message.id); syncSavePrompt(); } });
  hooks.on("userConnected", () => { if (asks.size) setTimeout(syncSavePrompt); });
  globalThis.game?.socket?.on?.(SOCKET, data => {
    if (data?.type === "askSaves" && hearAsk(data.id, data.ask, globalThis.game.messages?.has?.(data.id) ? data.id : messages().at(-1)?.id)) syncSavePrompt();
  });
  syncSavePrompt();
}
