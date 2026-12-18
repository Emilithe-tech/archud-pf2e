/**
 * The HUD's chat: Foundry's messages as condensed two-line entries, opened in place, with Foundry's own card one click
 * away. checks show their degree of success when PF2e lets the player see it, and damage rolls show their total and
 * types.
 */
import { MODULE_ID, number } from "./constants.mjs";
import { questionText } from "./recall-ask.mjs";
import { playersCanSeeName, visibleName } from "./pf2e.mjs";

export const CHAT_MIN_HEIGHT = 182;
const CHAT_MAX_HEIGHT = 760;
const CHAT_DEFAULT_SET = 430;
const CHAT_LIMIT = 60;
const SETTING = "actionHudChat";

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;

/* ---------- height ---------- */

export function chatMaxHeight(scale = 1) {
  const viewport = (globalThis.window?.innerHeight ?? 1080) / Math.max(1, number(scale, 1));
  return Math.max(CHAT_MIN_HEIGHT, Math.min(CHAT_MAX_HEIGHT, Math.round(viewport - 260)));
}

export function getChatLayout(scale = 1) {
  let stored = null;
  try { stored = globalThis.game.settings.get(MODULE_ID, SETTING); } catch { stored = null; }
  const max = chatMaxHeight(scale);
  const clamp = value => Math.round(Math.min(max, Math.max(CHAT_MIN_HEIGHT, number(value, CHAT_MIN_HEIGHT))));
  const height = clamp(stored?.height);
  return { height, set: clamp(stored?.set ?? CHAT_DEFAULT_SET), max, up: height > CHAT_MIN_HEIGHT };
}

export async function setChatLayout(changes, scale = 1) {
  const next = { ...getChatLayout(scale), ...changes };
  try { await globalThis.game.settings.set(MODULE_ID, SETTING, { height: next.height, set: next.set }); } catch { /* setting unavailable */ }
  return getChatLayout(scale);
}

export function nextChatSnap({ height, set, max }) {
  const snaps = [CHAT_MIN_HEIGHT, set, max].filter((value, index, list) => list.indexOf(value) === index);
  const index = snaps.findIndex(value => Math.abs(value - height) < 6);
  return snaps[(index + 1) % snaps.length];
}

/* ---------- who sees what you send ---------- */

const MODE_ICONS = Object.freeze({ public: "fa-solid fa-globe", gm: "fa-solid fa-user-shield", blind: "fa-solid fa-eye-slash", self: "fa-solid fa-user" });

function messageModes() {
  const modes = globalThis.CONFIG?.ChatMessage?.modes;
  return modes && Object.keys(modes).length ? modes : { public: { label: "public" } };
}

export function messageModesContext() {
  const modes = messageModes();
  let current = "";
  try { current = globalThis.game.settings.get("core", "messageMode"); } catch { current = ""; }
  const active = Object.hasOwn(modes, current) ? current : Object.keys(modes)[0];
  return Object.entries(modes).map(([key, mode]) => ({ key, label: mode?.label ? L(mode.label) : key, icon: mode?.icon || MODE_ICONS[key] || "fa-solid fa-eye", active: key === active }));
}

export async function setMessageMode(key) {
  if (!Object.hasOwn(messageModes(), key)) return;
  try { await globalThis.game.settings.set("core", "messageMode", key); } catch (error) { console.warn(`${MODULE_ID} | Could not change the message mode`, error); }
}

export function chatLogTools() {
  const messages = globalThis.game?.messages;
  return { canExport: typeof messages?.export === "function", canClear: Boolean(globalThis.game?.user?.isGM) && typeof messages?.flush === "function" };
}

export function exportChatLog() { globalThis.game?.messages?.export?.(); }
export function clearChatLog() { if (globalThis.game?.user?.isGM) return globalThis.game?.messages?.flush?.(); }

/* ---------- entries ---------- */

const textCache = new Map();

function htmlText(html, key = "") {
  if (key && textCache.has(key)) return textCache.get(key);
  let text = "";
  try {
    const parsed = new DOMParser().parseFromString(String(html ?? ""), "text/html");
    text = (parsed.body?.textContent ?? "").replace(/\s+/g, " ").trim();
  } catch { text = String(html ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(); }
  if (key) {
    if (textCache.size > 400) textCache.delete(textCache.keys().next().value);
    textCache.set(key, text);
  }
  return text;
}

/** A card's text as this user may read it: a hidden creature's name in PF2e's damage line reads as PF2e shows it to players. */
function cardText(message) {
  const key = `${message.id}:${message._stats?.modifiedTime ?? ""}`;
  const token = message.token ?? null;
  if (!token || globalThis.game?.user?.isGM || playersCanSeeName(token)) return htmlText(message.content, key);
  let html = String(message.content ?? "");
  try {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    for (const element of parsed.querySelectorAll(".target-name")) element.textContent = L("PF2E.Actor.ApplyDamage.TheTarget");
    html = parsed.body?.innerHTML ?? html;
  } catch { /* the plain text below still drops the markup */ }
  return htmlText(html, `${key}:hidden`);
}

/** The card's heading: the first <h4>/<strong> of PF2e's flavor, or its first words. */
function flavorTitle(message) {
  const flavor = String(message.flavor ?? "");
  const heading = flavor.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i)?.[1] ?? flavor.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i)?.[1] ?? "";
  const text = htmlText(heading || flavor);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

function ago(timestamp) {
  const seconds = Math.max(0, (Date.now() - number(timestamp, Date.now())) / 1000);
  if (seconds < 60) return L("ARCHUD.ActionHud.Chat.Now");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return F("ARCHUD.ActionHud.Chat.Minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return F("ARCHUD.ActionHud.Chat.Hours", { count: hours });
  return F("ARCHUD.ActionHud.Chat.Days", { count: Math.floor(hours / 24) });
}

const OUTCOME_TONE = Object.freeze({ criticalSuccess: "hit", success: "hit", failure: "miss", criticalFailure: "miss" });
const TYPE_LOOK = Object.freeze({
  "attack-roll": { icon: "fa-solid fa-hand-fist", tone: "combat" },
  "saving-throw": { icon: "fa-solid fa-shield-heart", tone: "basic" },
  "skill-check": { icon: "fa-solid fa-dice-d20", tone: "skill" },
  "perception-check": { icon: "fa-solid fa-eye", tone: "skill" },
  "spell-attack-roll": { icon: "fa-solid fa-wand-magic-sparkles", tone: "magic" },
  "counteract-check": { icon: "fa-solid fa-wand-magic-sparkles", tone: "magic" },
  initiative: { icon: "fa-solid fa-dice-d20", tone: "basic" },
  "damage-roll": { icon: "fa-solid fa-burst", tone: "combat" },
  "spell-cast": { icon: "fa-solid fa-wand-magic-sparkles", tone: "magic" },
  "damage-taken": { icon: "fa-solid fa-heart-crack", tone: "dim" }
});

/** Whether PF2e lets this user see a check's degree of success. */
export function resultsVisible(message) {
  if (globalThis.game?.user?.isGM) return true;
  const shown = globalThis.game?.pf2e?.settings?.metagame?.results;
  return shown !== false || Boolean(message.isAuthor);
}

function targetName(context) {
  const ref = context?.target?.token ?? context?.target?.actor;
  if (!ref) return "";
  const target = globalThis.fromUuidSync?.(ref);
  const token = target?.documentName === "Token" ? target : null;
  if (token && token.playersCanSeeName === false && !globalThis.game?.user?.isGM) return "";
  return String(token?.name ?? target?.name ?? "");
}

function pf2eEntry(message, context, base) {
  const look = TYPE_LOOK[context.type] ?? { icon: "fa-solid fa-dice-d20", tone: "basic" };
  const roll = message.rolls?.[0];
  const damage = message.flags?.pf2e?.damageRoll ?? null;
  const title = flavorTitle(message);
  const showOutcome = context.outcome && resultsVisible(message);
  const outcome = showOutcome ? { label: L(`ARCHUD.ActionHud.PF2e.Outcome.${context.outcome}`), tone: OUTCOME_TONE[context.outcome] ?? "wait" } : null;
  const target = targetName(context);
  const types = damage ? Object.keys(damage.types ?? {}) : [];
  const details = [];
  if (roll) details.push({ label: L(damage ? "ARCHUD.ActionHud.Chat.Damage" : context.type === "attack-roll" ? "ARCHUD.ActionHud.Chat.Attack" : "ARCHUD.ActionHud.Chat.Roll"), text: `${roll.formula} = ${roll.total}`, note: outcome?.label ?? "" });
  if (target) details.push({ label: L("ARCHUD.ActionHud.Chat.Target"), text: target, note: "" });
  if (context.dc?.value && (globalThis.game?.user?.isGM || globalThis.game?.pf2e?.settings?.metagame?.dcs)) details.push({ label: "DC", text: String(context.dc.value), note: "" });
  const text = context.type === "damage-taken" || context.type === "spell-cast" || context.type === "self-effect"
    ? cardText(message)
    : target ? F("ARCHUD.ActionHud.Chat.Toward", { names: target }) : roll ? "" : htmlText(message.content);
  return {
    ...base, kind: "card", icon: look.icon, tone: look.tone,
    head: [base.alias, title].filter(Boolean).join(" · "),
    outcome, total: roll && !damage ? String(roll.total) : "",
    text: text.length > 120 ? `${text.slice(0, 117)}…` : text,
    result: roll ? { value: String(roll.total), label: damage ? (types.length === 1 ? types[0] : L("ARCHUD.ActionHud.Chat.Damage")) : L("ARCHUD.ActionHud.Chat.Roll") } : null,
    details, expandable: true
  };
}

function rollEntry(message, base) {
  const roll = message.rolls?.[0];
  const flavor = htmlText(message.flavor);
  return {
    ...base, kind: "card", icon: "fa-solid fa-dice-d20", tone: "basic",
    head: [base.alias, flavor || roll?.formula].filter(Boolean).join(" · "),
    outcome: null, total: "", text: roll?.formula ?? "",
    result: roll ? { value: String(roll.total), label: L("ARCHUD.ActionHud.Chat.Roll") } : null,
    details: (message.rolls ?? []).map(entry => ({ label: L("ARCHUD.ActionHud.Chat.Roll"), text: `${entry.formula} = ${entry.total}`, note: "" })),
    expandable: true
  };
}

/** Who a message is from, by the name this user may see: a hidden NPC's message reads "Unknown Creature". */
function speakerName(message) {
  const alias = String(message.alias ?? message.speaker?.alias ?? message.author?.name ?? "");
  const speaker = message.speaker ?? {};
  const token = speaker.token ? globalThis.game?.scenes?.get?.(speaker.scene)?.tokens?.get?.(speaker.token) ?? null : null;
  return token ? visibleName(token, alias) : alias;
}

export function chatEntry(message) {
  if (!message || message.visible === false) return null;
  const alias = speakerName(message);
  const author = String(message.author?.name ?? "");
  const whisper = Array.isArray(message.whisper) ? message.whisper.length > 0 : Boolean(message.whisper?.size);
  const base = { id: message.id, alias, time: ago(message.timestamp), whisper, open: false };
  if (message.isContentVisible === false) {
    return { ...base, kind: "card", icon: "fa-solid fa-eye-slash", tone: "dim", head: alias, outcome: null, total: "", text: L("ARCHUD.ActionHud.Chat.Hidden"), result: null, details: [], expandable: false };
  }
  // A question a player asked on a critical failure: its answers, while it waits (the GMs only see it).
  const question = message.flags?.[MODULE_ID]?.question;
  if (question) {
    const answers = question.status === "open" && globalThis.game?.user?.isGM ? ["make", "write", "none"].map(kind => ({ kind, label: L(`ARCHUD.ActionHud.PF2e.Question.${kind}`) })) : null;
    return { ...base, kind: "card", icon: "fa-solid fa-circle-question", tone: "dim", head: alias, outcome: null, total: "", text: questionText(question, question.status === "open" ? null : question.answer ?? ""), result: null, details: [], expandable: false, ask: answers };
  }
  const context = message.flags?.pf2e?.context;
  if (context?.type) return pf2eEntry(message, context, base);
  if (message.flags?.pf2e?.damageRoll) return pf2eEntry(message, { type: "damage-roll" }, base);
  if (message.isRoll) return rollEntry(message, base);
  const styles = globalThis.CONST?.CHAT_MESSAGE_STYLES ?? {};
  const style = message.style;
  const inCharacter = style === styles.IC;
  const emote = style === styles.EMOTE;
  const speaking = inCharacter || emote || style === styles.OOC;
  const text = htmlText(message.content, `${message.id}:${message._stats?.modifiedTime ?? ""}`);
  if (speaking) {
    return { ...base, kind: "say", icon: emote ? "fa-solid fa-masks-theater" : "fa-solid fa-comment", tone: "say",
      head: inCharacter && author && author !== alias ? F("ARCHUD.ActionHud.Chat.As", { user: author, alias }) : alias,
      quote: inCharacter, emote, text, expandable: false };
  }
  const origin = message.flags?.pf2e?.origin;
  const head = origin ? [alias, flavorTitle(message) || htmlText(String(message.content ?? "").match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? "")].filter(Boolean).join(" · ") : alias;
  return { ...base, kind: "note", icon: origin ? "fa-solid fa-scroll" : "fa-solid fa-message", tone: origin ? "basic" : "dim", head, outcome: null, total: "", text: text.length > 140 ? `${text.slice(0, 137)}…` : text, result: null, details: [], expandable: true };
}

export function chatContext(state) {
  const messages = Array.from(globalThis.game?.messages?.contents ?? globalThis.game?.messages ?? []);
  const entries = [];
  for (let index = messages.length - 1; index >= 0 && entries.length < CHAT_LIMIT; index--) {
    const entry = chatEntry(messages[index]);
    if (entry) entries.unshift(entry);
  }
  for (const entry of entries) entry.open = entry.expandable && entry.id === state.chatOpenId;
  return { entries, layout: getChatLayout(state.scale), draft: state.chatDraft ?? "" };
}

export function chatTicker(state) {
  if (!state.unread) return null;
  const messages = Array.from(globalThis.game?.messages?.contents ?? globalThis.game?.messages ?? []);
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index]?.isAuthor) continue;
    const entry = chatEntry(messages[index]);
    if (!entry) continue;
    const text = entry.kind === "card" ? [entry.outcome?.label, entry.total, entry.text].filter(Boolean).join(" ") || entry.result?.value || "" : entry.text;
    return { head: entry.head, text, icon: entry.icon };
  }
  return null;
}

export function openFullCard(messageId) {
  const message = globalThis.game?.messages?.get?.(messageId);
  if (!message) return;
  const Popout = globalThis.CONFIG?.ChatMessage?.popoutClass ?? globalThis.foundry?.applications?.sidebar?.apps?.ChatPopout;
  try {
    new Popout({ message }).render({ force: true });
  } catch (error) {
    console.warn(`${MODULE_ID} | Could not open the full chat card`, error);
    globalThis.ui?.sidebar?.changeTab?.("chat", "primary");
  }
}
