/**
 * Composer views for the PF2e Action HUD, in the frame Veilrunner's composer template draws: a header (back, name,
 * chips), an optional row (weapon actions and rounds, or spell ranks), the art with its views, choice glyphs, and a
 * footer. The composer only gathers choices; PF2e makes the roll and posts its own card.
 */
import { INTEL_FACTS, IWR_KEYS, MODULE_ID, SAVE_KEYS, number } from "./constants.mjs";
import { resolveSteps } from "./macro.mjs";
import { chosenCastOption, evaluateActionAvailability, resolvedCost } from "./availability.mjs";
import { hudKindOf, hudTimingOf } from "./catalog.mjs";
import { mapIndex } from "./economy.mjs";
import { findStrike, loadedRounds, reloadActions, spellVariantActions, spellVariants, strikeUsage, weaponAuxiliaries } from "./execution.mjs";
import { HOLD_COST, HOLD_TRIGGERS, canReady } from "./held.mjs";
import { activeConditions, armorClass, immunitiesWeaknessesResistances, pf2eActions, saveModifier } from "./pf2e.mjs";
import { creatureKey, iwrSlug, knownFacts, partyKey } from "./target-intel.mjs";
import { actorArt, costOf, heroGauges, tokenDistance, actorToken } from "./projection.mjs";
import { spellSummary } from "./spells.mjs";
import { partyCards } from "./party.mjs";
import { attackLabel, damageForTarget, heroRerollable, mustRollDamage, regionTokens, saveLabel, spellHeals, wantedDamage, weaponToggles } from "./outcomes.mjs";

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const P = key => `ARCHUD.ActionHud.PF2e.${key}`;
const signed = value => (number(value) > 0 ? `+${number(value)}` : number(value) < 0 ? `−${-number(value)}` : "+0");
const ownImage = img => img && !/^icons\/svg\/|systems\/pf2e\/icons\/actions\//.test(String(img)) ? img : "";
const titleCase = value => String(value ?? "").replace(/(^|[-\s])\w/g, match => match.toUpperCase()).replace(/-/g, " ");
const RECALL_SKILLS = Object.freeze(["arcana", "crafting", "medicine", "nature", "occultism", "religion", "society"]);

/** "Piercing" rather than PF2e's "Versatile P" for a versatile weapon's damage choice. */
function damageTypeName(type, fallback) {
  const key = globalThis.CONFIG?.PF2E?.damageTypes?.[type];
  const name = key ? L(key) : "";
  return name && name !== key ? name : titleCase(String(type ?? "")) || L(String(fallback ?? ""));
}

/** PF2e's inline roll and link syntax as the reader sees it ("basic Reflex", "2d6 fire", "20-foot burst"). */
function plainEnrichers(text) {
  const parts = inner => Object.fromEntries(String(inner).split("|").map((part, index) => {
    const [key, ...rest] = part.split(":");
    return rest.length ? [key.trim(), rest.join(":").trim()] : [index === 0 ? "type" : part.trim(), index === 0 ? part.trim() : true];
  }));
  return String(text ?? "")
    .replace(/\[\[\/\w+\s+([^\]]*)\]\](?:\{([^}]*)\})?/g, (match, inner, label) => label ?? inner.replace(/#.*$/, "").trim())
    .replace(/@Damage\[((?:[^[\]]|\[[^[\]]*\])*)\](?:\{([^}]*)\})?/g, (match, inner, label) => label ?? inner.split("|")[0].replace(/\[([^\]]*)\]/g, " $1").replace(/[()]/g, "").replace(/\s+/g, " ").trim())
    .replace(/@Check\[([^\]]*)\](?:\{([^}]*)\})?/g, (match, inner, label) => {
      if (label) return label;
      const data = parts(inner);
      return [data.basic ? "basic" : "", titleCase(data.type ?? ""), data.dc ? `DC ${data.dc}` : ""].filter(Boolean).join(" ");
    })
    .replace(/@Template\[([^\]]*)\](?:\{([^}]*)\})?/g, (match, inner, label) => label ?? (() => { const data = parts(inner); return `${data.distance ?? ""}-foot ${data.type ?? ""}`.trim(); })())
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/@UUID\[[^\]]*?([^.\]]+)\]/g, "$1")
    .replace(/@\w+\[([^\]]*)\]/g, "$1");
}

function stripHtml(html, limit = 600) {
  // Paragraphs, list items and rules run together in textContent ("…10 minutes.Critical Success"): space them first.
  const spaced = String(html ?? "").replace(/<\/(?:p|li|h\d|div|tr|td|th|ul|ol|blockquote)>|<br\s*\/?>|<hr[^>]*>/gi, "$& ");
  let text = "";
  try {
    text = (new DOMParser().parseFromString(spaced, "text/html").body?.textContent ?? "");
  } catch { text = spaced.replace(/<[^>]*>/g, " "); }
  text = plainEnrichers(text).replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/**
 * A PF2e description for the composer's Rules view (live round 7, Emily: "text issues with the descriptions, we might
 * just need a button for that"): every paragraph, its bold lead ("Critical Success", "Heightened (+1)", "Activate—…")
 * apart, PF2e's action glyphs kept as glyphs and inline rolls read as text. Plain text only, so nothing from the item
 * is rendered as HTML.
 */
export function rulesBlocks(html) {
  const source = String(html ?? "").trim();
  if (!source) return [];
  const blocks = [];
  const clean = text => plainEnrichers(String(text ?? "")).replace(/\s+/g, " ");
  const add = (label, parts, bullet = false) => {
    const tidy = parts.map(part => part.glyph ? part : { text: clean(part.text) }).filter(part => part.glyph || part.text);
    if (tidy.length && !tidy[0].glyph) tidy[0] = { text: tidy[0].text.replace(/^\s+/, "") };
    if (tidy.length && !tidy.at(-1).glyph) tidy[tidy.length - 1] = { text: tidy.at(-1).text.replace(/\s+$/, "") };
    const lead = clean(label).trim();
    if (lead || tidy.some(part => part.glyph || part.text.trim())) blocks.push({ label: lead, parts: tidy.filter(part => part.glyph || part.text), bullet });
  };
  let doc = null;
  try { doc = typeof DOMParser === "function" ? new DOMParser().parseFromString(source, "text/html") : null; } catch { doc = null; }
  if (typeof doc?.body?.children?.[Symbol.iterator] !== "function") {
    // No DOM (tests): the same reading with patterns — a paragraph's bold lead, PF2e's action glyphs, the rest as text.
    for (const chunk of source.split(/<\/p>|<\/li>|<br\s*\/?>|<hr[^>]*>/i)) {
      const body = chunk.replace(/^\s*<(?:p|li)[^>]*>/i, "");
      const lead = body.match(/^\s*<(strong|b)>([\s\S]*?)<\/\1>/i);
      const rest = lead ? body.slice(lead[0].length) : body;
      const parts = rest.split(/<span class="action-glyph">([^<]*)<\/span>/i)
        .map((piece, index) => index % 2 ? { glyph: piece.trim() } : { text: piece.replace(/<[^>]*>/g, " ") });
      add(lead ? lead[2].replace(/<[^>]*>/g, "") : "", parts, /<li/i.test(chunk));
    }
    return blocks;
  }
  const inline = (node, parts) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) parts.push({ text: child.textContent });
      else if (child.nodeType === 1 && child.classList?.contains("action-glyph")) parts.push({ glyph: child.textContent.trim() });
      else if (child.nodeType === 1) inline(child, parts);
    }
    return parts;
  };
  const paragraph = (element, bullet = false) => {
    const first = [...element.childNodes].find(child => child.nodeType === 1 || child.textContent.trim());
    const lead = first?.nodeType === 1 && /^(strong|b)$/i.test(first.tagName) ? first : null;
    const parts = [];
    for (const child of element.childNodes) {
      if (child === lead) continue;
      inline({ childNodes: [child] }, parts);
    }
    add(lead?.textContent ?? "", parts, bullet);
  };
  const walk = node => {
    for (const child of node.children) {
      const tag = child.tagName.toLowerCase();
      if (tag === "hr") { if (blocks.length) blocks.push({ rule: true }); }
      else if (tag === "li") paragraph(child, true);
      else if (/^(ul|ol|div|section|blockquote|article)$/.test(tag)) walk(child);
      else if (/^(p|h\d|table)$/.test(tag) || child.textContent.trim()) paragraph(child);
    }
  };
  walk(doc.body);
  if (!blocks.length) add("", [{ text: doc.body.textContent }]);
  while (blocks.at(-1)?.rule) blocks.pop();
  return blocks;
}

/* ---------- shared pieces ---------- */

const chevrons = count => ({ actions: true, count: Math.max(0, number(count)) });

function stepPips(max, count) {
  const shown = Math.min(Math.max(1, number(max, 1)), 3);
  return { pips: Array.from({ length: shown }, (_, index) => ({ on: index < count })), more: count > shown ? `×${count}` : "" };
}

function pickGroup(id, caption, key, items, selected) {
  return { id, caption, items: items.map(item => ({ ...item, kind: "pick", key, active: String(item.value) === String(selected) })) };
}

function stepItem(key, { label, icon, max = 1, count = 0, tooltip = "", locked = false, top = null, sub = "" }) {
  return { kind: "step", key, label, icon, max, count, tooltip, locked, sub, active: count > 0, top: top ?? stepPips(max, count) };
}

function views(state, list) {
  const current = list.some(view => view.id === state.view) ? state.view : "quick";
  return { current, tabs: list.map(view => ({ ...view, active: view.id === current })) };
}

export function costText(action, selections = {}) {
  const timing = hudTimingOf(action);
  if (timing === "reaction") return L(P("Reaction"));
  if (timing === "free") return L(P("Free"));
  if (action?.cost?.type === "long") return action.castTime ?? "";
  const count = number(resolvedCost(action, selections).actions);
  return F(P(count === 1 ? "ActionCount" : "ActionsCount"), { count });
}

/**
 * A button's verb and its cost as PF2e's own action glyphs ("Strike ◆", "Cast ◆◆", "Shield Block ⤾"), with the cost
 * in words only when it isn't actions (a 10-minute cast).
 */
function verbCost(verb, action, selections = {}) {
  const cost = costOf(action, selections);
  if (cost?.actions || cost?.reaction || cost?.free) return { label: verb, cost };
  return { label: [verb, costText(action, selections)].filter(Boolean).join(" · "), cost: null };
}

/** Distance in feet from a PF2e range text ("30 feet", "touch") or a number. */
function rangeFeet(value) {
  if (Number.isFinite(Number(value))) return Number(value);
  const match = String(value ?? "").match(/(\d+)\s*(?:feet|ft)/i);
  return match ? Number(match[1]) : String(value ?? "").toLowerCase().includes("touch") ? 5 : 0;
}

/** Everyone you have targeted, by the names your table can see. */
function targetNames(env) {
  const tokens = env.tokens ?? (env.token ? [env.token] : []);
  return tokens.map(token => {
    const document = token?.document ?? token;
    const visible = globalThis.game?.user?.isGM || document?.playersCanSeeName !== false;
    return visible ? (document?.name ?? token?.actor?.name ?? "") : L(P("Creature"));
  }).filter(Boolean);
}

function targetChip(env, { range = 0 } = {}) {
  if (!env.presentation?.selected) return { id: "target", icon: "fa-solid fa-crosshairs", value: L("ARCHUD.ActionHud.TargetPanel.None"), label: "", tone: "dim" };
  const distance = tokenDistance(actorToken(env.owner ?? env.actor), env.token);
  const units = globalThis.canvas?.scene?.grid?.units || "ft";
  const inRange = !range || distance === null || distance <= range;
  const more = Math.max(0, (env.tokens?.length ?? 1) - 1);
  return {
    id: "target", icon: more ? "fa-solid fa-users-viewfinder" : "fa-solid fa-crosshairs",
    value: more ? `${env.presentation.name} +${more}` : env.presentation.name,
    label: [distance === null ? "" : `${distance} ${units}`, range && distance !== null ? L(inRange ? "ARCHUD.ActionHud.TargetPanel.InRange" : "ARCHUD.ActionHud.TargetPanel.OutOfRange") : ""].filter(Boolean).join(" · "),
    tone: range && distance !== null ? (inRange ? "ok" : "bad") : ""
  };
}

function foot(owner, action, selections, { verb = P("Use"), icon = "fa-solid fa-play", plan = true, primary = {} } = {}) {
  const availability = evaluateActionAvailability({ actor: owner, action, selections });
  return {
    chat: { action: "sendToChat", icon: "fa-solid fa-comment", label: L(P("ToChatTip")) },
    plan: plan && !action.actorUuid,
    hold: !action.actorUuid && canReady(action) && hudTimingOf(action) !== "reaction" ? { label: L(P("Ready")), cost: chevrons(HOLD_COST) } : null,
    primary: { ...verbCost(L(verb), action, selections), icon, action: "useComposer", disabled: !availability.available, reason: availability.reason, ...primary }
  };
}

function breakdownRows(statistic) {
  const modifiers = Array.from(statistic?.modifiers ?? statistic?._modifiers ?? []).filter(modifier => modifier && modifier.enabled !== false && !modifier.ignored);
  return modifiers.map(modifier => ({ label: String(modifier.label ?? modifier.slug ?? ""), value: signed(modifier.modifier ?? modifier.value) }));
}

/**
 * What PF2e's Check Modifiers dialog would have asked, asked here instead: roll twice (fortune or misfortune, where PF2e
 * accepts it), a situational circumstance bonus or penalty, and a secret roll. Rolls from the HUD skip PF2e's dialog.
 */
function rollBar(selections = {}, { fortune = true } = {}) {
  const toggle = (key, value, label, icon) => ({ key, value, label, icon, active: String(selections[key] ?? "") === String(value) });
  const bonus = Math.trunc(number(selections.bonus));
  return {
    toggles: [
      ...(fortune ? [toggle("twice", "keep-higher", L(P("FortuneTip")), "fa-solid fa-clover"), toggle("twice", "keep-lower", L(P("MisfortuneTip")), "fa-solid fa-cloud-rain")] : []),
      toggle("secret", "1", L(P("SecretTip")), "fa-solid fa-eye-slash")
    ],
    bonus: bonus ? signed(bonus) : "±0", bonusOn: Boolean(bonus), bonusTip: L(P("SituationalTip"))
  };
}

const bonusOf = selections => Math.trunc(number(selections?.bonus));
const bonusRow = selections => bonusOf(selections) ? [{ label: L(P("Situational")), value: signed(bonusOf(selections)) }] : [];
const sheetButton = () => ({ action: "openItem", icon: "fa-solid fa-file-lines", label: L(P("Sheet")) }); // the book is the Rules button (live round 7)

/* ---------- design board rounds 7–12: the art's caption, the rules text, the damage formula ---------- */

/** The art's caption: the action cost, then the traits, on one line (round 11). */
// Live round 7 (Emily: "remove the action icon from the image and make it traits only"): the cost is on the buttons.
function artLine(cost, traits) {
  return { cost: null, traits: [...new Set(traits.filter(Boolean))].slice(0, 6) };
}

const traitLabel = slug => {
  const key = globalThis.CONFIG?.PF2E?.actionTraits?.[slug] ?? globalThis.CONFIG?.PF2E?.weaponTraits?.[slug] ?? globalThis.CONFIG?.PF2E?.spellTraits?.[slug] ?? globalThis.CONFIG?.PF2E?.magicTraditions?.[slug];
  const label = key ? L(key) : "";
  return label && label !== key ? label : titleCase(slug);
};

/** Rules text under the rows: a sentence or two, then the degrees of success in bold, as PF2e writes them. */
function rulesText(text, degrees = []) {
  const parts = degrees.filter(entry => entry.text).map(entry => ({ label: L(P(`Degree.${entry.key}`)), text: entry.text }));
  return text || parts.length ? { text, degrees: parts } : null;
}

const firstSentence = text => (String(text ?? "").match(/^.*?[.!?](?=\s|$)/)?.[0] ?? String(text ?? "")).trim();

/**
 * A PF2e description as the composer shows it, short enough to fit without scrolling: its opening sentence, then the
 * first sentence of each degree of success and each heightened entry, with their labels in bold as the sheet has them.
 * The whole text stays in the tooltip.
 */
function summaryText(full) {
  const text = String(full ?? "").trim();
  if (!text) return null;
  const marks = /(?:^|(?<=[.!?:]\s))(Critical Success|Critical Failure|Success|Failure|Heightened \([^)]*\)|Heightened \d+(?:st|nd|rd|th))(?=\s)/g;
  const found = [...text.matchAll(marks)];
  const opening = firstSentence(found.length ? text.slice(0, found[0].index) : text);
  const degrees = found.map((match, index) => ({ label: match[1], text: firstSentence(text.slice(match.index + match[1].length, found[index + 1]?.index ?? text.length)) }));
  return { text: opening, degrees, full: text };
}

/** The Rules view of a Strike: PF2e's whole Strike text, then the weapon's own (its activations, like Stoke Flames). */
function strikeRules(weapon) {
  const traits = new Set(weapon?.system?.traits?.value ?? []);
  const kind = traits.has("unarmed") ? "Unarmed" : [...traits].some(trait => trait.startsWith("thrown") || trait === "combination") ? "Combined"
    : weapon?.isMelee === false || weapon?.system?.range ? "Ranged" : "Melee";
  const own = key => { const text = L(`PF2E.Strike.${kind}.${key}`); return text && !text.startsWith("PF2E.") ? text : ""; };
  const any = key => own(key) || (t => t && !t.startsWith("PF2E.") ? t : "")(L(`PF2E.Strike.Default.${key}`));
  const blocks = [
    any("Description") ? { label: "", parts: [{ text: any("Description") }] } : null,
    any("CriticalSuccess") ? { label: L(P("Degree.criticalSuccess")), parts: [{ text: any("CriticalSuccess") }] } : null,
    any("Success") ? { label: L(P("Degree.success")), parts: [{ text: any("Success") }] } : null
  ].filter(Boolean);
  const item = rulesBlocks(weapon?.system?.description?.value);
  return item.length ? [...blocks, { head: weapon?.name ?? "" }, ...item] : blocks;
}

/** PF2e's own Strike text (melee, ranged, thrown, unarmed), with what a success and a critical success do. */
function strikeRulesText(weapon) {
  const traits = new Set(weapon?.system?.traits?.value ?? []);
  const kind = traits.has("unarmed") ? "Unarmed" : [...traits].some(trait => trait.startsWith("thrown") || trait === "combination") ? "Combined"
    : weapon?.isMelee === false || weapon?.system?.range ? "Ranged" : "Melee";
  const pick = key => {
    const own = L(`PF2E.Strike.${kind}.${key}`);
    return own && own !== `PF2E.Strike.${kind}.${key}` ? own : L(`PF2E.Strike.Default.${key}`);
  };
  const clean = text => String(text ?? "").startsWith("PF2E.") ? "" : text;
  const first = text => (String(text).match(/^.*?[.!?](?=\s|$)/)?.[0] ?? String(text)).trim();
  return rulesText(first(clean(pick("Description"))), [{ key: "criticalSuccess", text: clean(L("PF2E.Strike.Default.CriticalSuccess")) }, { key: "success", text: first(clean(pick("Success"))).replace(/,.*$/, ".") }]);
}

// PF2e's own damage-type icons (its DAMAGE_TYPE_ICONS; Foundry ships the Font Awesome set they come from), as its chat card shows them.
const DAMAGE_ICONS = Object.freeze({ slashing: "fa-solid fa-axe", piercing: "fa-solid fa-bow-arrow", bludgeoning: "fa-solid fa-hammer",
  fire: "fa-solid fa-fire", cold: "fa-solid fa-snowflake", electricity: "fa-solid fa-bolt", acid: "fa-solid fa-vial", sonic: "fa-solid fa-waveform-lines",
  force: "fa-solid fa-sparkles", vitality: "fa-solid fa-sun", void: "fa-solid fa-skull", mental: "fa-solid fa-brain", poison: "fa-solid fa-spider", spirit: "fa-solid fa-ghost",
  bleed: "fa-solid fa-droplet", precision: "fa-solid fa-crosshairs" });

/**
 * PF2e's damage formula ("1d8 + 4 slashing + 1 fire", or "(1d8 + 4) slashing + 1d6 persistent fire") as the Damage row
 * shows it: the weapon's own dice first ("1d8+4"), then each other type as an icon and its dice ("🔥 1").
 */
export function formulaParts(formula) {
  const text = String(formula ?? "").trim();
  if (!text) return null;
  const parts = [];
  let current = [];
  for (const token of text.split(/\s+\+\s+/)) {
    const typed = token.match(/^(.*?)\s+([a-z][a-z\s]*)$/i);
    if (typed && /\d/.test(typed[1])) {
      current.push(typed[1]);
      parts.push({ expr: current.join("+"), type: typed[2].trim().toLowerCase() });
      current = [];
    } else current.push(token);
  }
  if (current.length) parts.push({ expr: current.join("+"), type: "" });
  const tidy = expr => expr.replace(/\s+/g, "").replace(/^\((.*)\)$/, "$1");
  const [main, ...rest] = parts.filter(part => part.expr);
  if (!main) return null;
  const mainType = main.type.split(" ").pop();
  return { formula: tidy(main.expr), type: mainType, icon: DAMAGE_ICONS[mainType] ?? "", extras: rest.map(part => ({ text: tidy(part.expr), icon: DAMAGE_ICONS[part.type.split(" ").pop()] ?? "fa-solid fa-burst", type: part.type.split(" ").pop() })) };
}


/* ---------- strikes ---------- */

const AUX_ICONS = Object.freeze({ draw: "fa-solid fa-hand", "pick-up": "fa-solid fa-hand", retrieve: "fa-solid fa-box-open", grip: "fa-solid fa-hands", sheathe: "fa-solid fa-box-archive", drop: "fa-solid fa-hand-holding", modular: "fa-solid fa-gears", boost: "fa-solid fa-bolt", "tower-shield": "fa-solid fa-shield" });

function usageLabel(usage, index) {
  if (index === 0) return L(P("Wielded"));
  const type = usage?.item?.altUsageType;
  return L(P(type === "thrown" ? "Thrown" : "Melee"));
}

function strikeRange(owner, strike) {
  const increment = number(strike?.item?.range?.increment ?? strike?.item?.system?.range);
  if (increment) return increment;
  try { return number(owner?.getReach?.({ action: "attack", weapon: strike.item }), 5) || 5; } catch { return 5; }
}

/** Ammunition in the inventory this weapon can load, like PF2e's reload window lists it: usable first, empty ones after. */
function reloadChoices(owner, strike) {
  const weapon = strike?.item;
  const carried = [
    ...(owner?.itemTypes?.ammo ?? []).filter(item => !item.isStowed),
    ...(owner?.itemTypes?.weapon ?? []).filter(item => item.system?.usage?.canBeAmmo)
  ].filter(item => item.isAmmoFor?.(weapon));
  const items = carried.length ? carried : (strike?.ammunition?.compatible ?? []).map(entry => owner?.items?.get?.(entry.id) ?? { id: entry.id, name: entry.label, quantity: null });
  return items.map(item => {
    const uses = item.system?.uses;
    const magazine = item.type === "ammo" && number(uses?.max) > 1;
    const depleted = item.quantity === 0 || (magazine && number(uses?.value) === 0);
    return { id: item.id, name: item.name, img: ownImage(item.img), quantity: item.quantity, uses: magazine ? `${number(uses.value)}/${number(uses.max)}` : "", depleted };
  }).sort((a, b) => Number(a.depleted) - Number(b.depleted));
}

/** What's in the weapon, for a chip on its picture: the loaded ammunition and how much, or "Empty". */
function loadedOnArt(ammo) {
  const loaded = ammo?.loaded ?? [];
  const { count, capacity } = loadedRounds(ammo);
  if (!loaded.length || !count) return { img: "", text: L(P("Empty")), empty: true };
  const first = loaded[0];
  const names = [...new Set(loaded.map(entry => entry.name))].join(", ");
  return { img: ownImage(first.img), text: capacity > 1 ? `${names} ${count}/${capacity}` : names, empty: false };
}

/** What's loaded, each with Unload, and Reload while there's room: the composer's contextual ammunition row. */
function loadedRowFor(owner, strike, rounds, { canReload = false } = {}) {
  const loaded = strike?.ammunition?.loaded ?? [];
  if (!loaded.length && !canReload) return null;
  return {
    caption: L(P("LoadedNow")),
    items: loaded.map(entry => ({ id: entry.id, name: entry.name, img: ownImage(entry.img), count: rounds.capacity > 1 || number(entry.max) > 1 ? `${number(entry.quantity)}/${number(entry.max)}` : "" })),
    reload: canReload ? { label: L(P("Reload")) } : null
  };
}

/** The composer's Reload view: what's loaded now, and the ammunition in your inventory to load next. */
function reloadView(owner, action, state, env, { strike, acts, chips, rounds, reload, loadedArt, loadedRow }) {
  const selections = state.selections ?? {};
  const ammo = strike.ammunition;
  const choices = reloadChoices(owner, strike);
  const usable = choices.filter(choice => !choice.depleted);
  const current = usable.find(choice => choice.id === selections.loadAmmo) ?? usable[0] ?? null;
  const cost = reload ?? 1;
  const disabled = rounds.full ? L(P("AlreadyLoaded")) : !current ? L(P("NoAmmo")) : "";
  const availability = evaluateActionAvailability({ actor: owner, action: { ...action, cost: { type: "action", actions: cost }, canAttack: true }, selections: {} });
  return {
    kind: "weapon", title: strike.label ?? action.name,
    subtitle: [L(P("Reload")), F(P(cost === 1 ? "ActionCount" : "ActionsCount"), { count: cost })].join(" · "),
    chips,
    weaponRow: { acts, cells: [], count: "" },
    art: {
      img: ownImage(strike.item?.img), icon: "fa-solid fa-arrows-rotate", color: "var(--ah-k-weapon)", loaded: loadedArt,
      big: L(P("Reload")), small: "",
      nums: null, views: views(state, [{ id: "quick", label: "ARCHUD.ActionHud.Views.quick", icon: "fa-solid fa-image" }]).tabs, rows: null
    },
    groups: [],
    ammoCards: choices.map(choice => ({
      value: choice.id, name: choice.name, img: choice.img, active: choice.id === current?.id, locked: choice.depleted,
      count: choice.uses ? F(P("UsesLeft"), { uses: choice.uses }) : choice.quantity === null || choice.quantity === undefined ? "" : `×${choice.quantity}`,
      note: choice.depleted ? L(P("Depleted")) : ""
    })),
    empty: choices.length ? "" : L(P("NoAmmoCarried")),
    loadedRow: loadedRow?.items?.length ? { ...loadedRow, reload: null } : null,
    defaults: { reload: String(cost), ...(current ? { loadAmmo: current.id } : {}) },
    reloadView: true,
    summary: "",
    foot: {
      secondary: strike.item?.id ? sheetButton() : null,
      // A reload can be planned for your turn, even while it isn't your turn yet.
      plan: !action.actorUuid && !rounds.full && Boolean(current),
      primary: { label: L(P("Reload")), cost: chevrons(cost), icon: "fa-solid fa-arrows-rotate", action: "useComposer",
        disabled: Boolean(disabled) || !availability.available, reason: disabled || availability.reason }
    }
  };
}

function strikeComposer(owner, action, state, env) {
  const strike = findStrike(owner, action);
  if (!strike) return null;
  const selections = state.selections ?? {};
  const usage = strikeUsage(strike, selections);
  const usageIndex = Number.isInteger(Number(selections.usage)) ? Number(selections.usage) : 0;
  const area = ["area-fire", "auto-fire"].includes(usage?.type);
  const recommended = area ? 0 : mapIndex(env.ownerEconomy);
  const requested = Number(selections.variant);
  const variantIndex = Number.isInteger(requested) && requested >= 0 && requested < (usage?.variants?.length ?? 0) ? requested : recommended;
  const variant = usage?.variants?.[variantIndex];
  const total = number(usage?.totalModifier) + number(variant?.penalty) + bonusOf(selections);
  const hitRows = [...breakdownRows(usage), { label: L("ARCHUD.ActionHud.AttackRoll.MultiAttack"), value: number(variant?.penalty) ? signed(variant.penalty) : "0" }, ...bonusRow(selections)];
  const formulas = env.formulas ?? {};
  const baseDamage = (() => {
    const damage = usage?.item?.system?.damage;
    return damage?.dice && damage?.die ? `${damage.dice}${damage.die} ${damage.damageType ?? ""}`.trim() : "";
  })();
  const view = views(state, [
    { id: "quick", label: "ARCHUD.ActionHud.Views.quick", icon: "fa-solid fa-image" },
    { id: "attack", label: "ARCHUD.ActionHud.Views.attack", icon: "fa-solid fa-crosshairs" }
  ]);
  const acts = [
    { id: "strike", label: L(P("Strike")), icon: "fa-solid fa-hand-fist", literal: true, active: !state.sub || state.sub === "strike" || state.sub.startsWith("usage:") ? usageIndex === 0 : false },
    ...(strike.altUsages ?? []).map((alt, index) => ({ id: `usage:${index + 1}`, label: usageLabel(alt, index + 1), icon: "fa-solid fa-arrows-turn-to-dots", literal: true, active: usageIndex === index + 1 })),
    ...weaponAuxiliaries(strike).map(({ aux, index }) => ({ id: `aux:${index}`, label: aux.label, icon: AUX_ICONS[aux.annotation] ?? (aux.action === "raise-a-shield" ? "fa-solid fa-shield" : "fa-solid fa-hand"), literal: true, needs: strike.ready === false && aux.annotation === "draw" }))
  ];
  // Weapons that reload (crossbows, firearms) get a Reload act; it loads one round of the ammunition picked below.
  const ammo = strike.ammunition;
  const reload = reloadActions(strike);
  const rounds = loadedRounds(ammo);
  const empty = Boolean(ammo?.requiresReload && rounds.capacity && rounds.count === 0);
  // Reloading and unloading are contextual: an empty weapon's composer is the Reload view (it can't Strike), and a
  // loaded one lists what's loaded, with Unload, and Reload while there's room.
  const reloads = reload !== null && Boolean(ammo?.requiresReload);
  // Right after a shot the weapon is empty, but the shot's result stays on screen until it's dealt with (testing, Dec 10:
  // the crossbow's miss and its damage buttons went away the moment it fired).
  const reloading = reloads && (state.sub === "reload" || (empty && !state.result));
  if (reloads && empty) acts.splice(0, 1);
  const loadedRow = reloads ? loadedRowFor(owner, strike, rounds, { canReload: !rounds.full && reloadChoices(owner, strike).some(choice => !choice.depleted) && !reloading }) : null;
  const groups = [];
  if (!area && usage?.variants?.length > 1) {
    groups.push(pickGroup("map", L("ARCHUD.ActionHud.AttackRoll.MultiAttack"), "variant", usage.variants.map((entry, index) => ({
      value: index, label: signed(number(usage.totalModifier) + number(entry.penalty)), icon: ["fa-solid fa-1", "fa-solid fa-2", "fa-solid fa-3"][index] ?? "fa-solid fa-circle-dot",
      sub: L(P(["Attack1", "Attack2", "Attack3"][index] ?? "Attack3")), tooltip: String(entry.label ?? "")
    })), variantIndex));
  }
  // The Damage row (Round 15, Emily picked B): the formula on a row of its own, with each type's icon (and the type's name
  // when there's one); a weapon with a choice of type (versatile) gets a Type row under it, so changing the formula
  // (Stoke Flames: 1 → 1d6) never moves the choice.
  const damageTail = formulaParts(formulas.hit || baseDamage);
  if (damageTail && !area) {
    damageTail.word = damageTail.type ? damageTypeName(damageTail.type, titleCase(damageTail.type)) : "";
    groups.push({ id: "damage", caption: L(P("DamageRow")), items: [], tail: damageTail });
  }
  if (strike.versatileOptions?.length) {
    const current = selections.versatile || strike.versatileOptions.find(option => option.selected)?.value;
    groups.push(pickGroup("versatile", L(P("TypeRow")), "versatile", strike.versatileOptions.map(option => ({ value: option.value, label: damageTypeName(option.value, option.label), icon: DAMAGE_ICONS[option.value] ?? "fa-solid fa-burst" })), current));
  }
  // The weapon's abilities (round 12): PF2e's roll-option toggles for it, as switches.
  const toggles = weaponToggles(owner, strike.item);
  if (toggles.length) {
    groups.push({ id: "abilities", caption: L(P("Abilities")), items: [], toggles: toggles.map(toggle => ({ ...toggle, cost: toggle.actions ? { actions: true, count: toggle.actions } : null })) });
  }
  if (ammo && !ammo.requiresReload) {
    // Bows and slings shoot straight from what you carry: pick which.
    const current = selections.ammo || ammo.selected?.id || ammo.compatible?.[0]?.id;
    const items = (ammo.compatible ?? []).map(entry => ({ value: entry.id, label: L(String(entry.label ?? "")), icon: "fa-solid fa-ellipsis" }));
    groups.push(items.length
      ? pickGroup("ammo", L(P("Ammo")), "ammo", items, current)
      : { id: "ammo", caption: L(P("Ammo")), items: [{ kind: "pick", key: "ammo", value: "", label: L(P("NoAmmo")), icon: "fa-solid fa-ban", locked: true, active: false }] });
  }
  // The header keeps the to-hit (like a spell's DC) with the MAP tag beside it (round 10); the damage is in the rows.
  const chips = [
    area ? null : { id: "hit", value: signed(total), label: L(P("ToHit")), rows: hitRows },
    targetChip(env, { range: strikeRange(owner, strike) })
  ].filter(Boolean);
  const penalty = number(variant?.penalty);
  const mapTag = area || !(usage?.variants?.length > 1) ? null : { cls: `ah-map map-${Math.min(variantIndex, 2)}`, text: penalty ? F(P("Map"), { value: String(penalty).replace("-", "−") }) : L(P("MapNone")) };
  const loadedArt = reloads ? loadedOnArt(ammo) : null;
  if (reloading) return reloadView(owner, action, state, env, { strike, acts, chips, rounds, reload, loadedArt, loadedRow });
  const ready = strike.ready !== false && strike.canAttack !== false && !empty;
  let verb = foot(owner, action, selections, { verb: P("Strike"), icon: "fa-solid fa-hand-fist" });
  if (ready && !area) verb.rollBar = rollBar(selections);
  if (strike.item?.id) verb.secondary = sheetButton();
  if (!ready) verb.primary = { ...verb.primary, disabled: true, reason: L(P(empty ? "NotLoaded" : "NotWielded")) };
  // After the attack (rounds 9–12): the result card on the right; the main button is the next step, the one beside it
  // the other roll (the way out if the result was worked out wrong). A hit has to be rolled before striking again.
  const result = state.result ?? null;
  let out = { kind: "strike" };
  if (result) {
    out = { kind: "strike", card: strikeOutcomeCard(owner, state) };
    const want = wantedDamage(result);
    const strikeAgain = verb.primary;
    const roll = kind => ({ label: L(P(kind === "critical" ? "Critical" : "Damage")), icon: "fa-solid fa-burst", action: "rollDamage", kind, disabled: false, reason: "" });
    verb = { chat: verb.chat, plan: false, hold: null, secondary: null, primary: strikeAgain, alt: null };
    if (result.rolled) verb.primary = strikeAgain;
    else if (want === "critical") { verb.primary = roll("critical"); verb.alt = roll("damage"); }
    else if (want === "damage") { verb.primary = roll("damage"); verb.alt = roll("critical"); }
    else verb.alt = roll("damage");
    if (mustRollDamage(result) && verb.primary?.action === "useComposer") verb.primary = { ...verb.primary, disabled: true, reason: L(P("RollDamageFirst")) };
    // An empty weapon that reloads: once the damage is rolled (or it missed), the next step is Reload.
    if (reloads && empty && verb.primary === strikeAgain) verb.primary = { label: L(P("Reload")), icon: "fa-solid fa-arrows-rotate", action: "weaponAct", act: "reload", disabled: false, reason: "" };
  }
  return {
    kind: "weapon", title: strike.label ?? action.name,
    subtitle: [L("ARCHUD.ActionHud.Kinds.weapon"), titleCase(strike.item?.system?.group ?? ""), costText(action, selections)].filter(Boolean).join(" · "),
    chips,
    // With nothing chosen yet, a bow shoots the first ammunition you carry.
    defaults: ammo && !ammo.requiresReload && ammo.compatible?.length && !(selections.ammo || ammo.selected?.id) ? { ammo: ammo.compatible[0].id } : null,
    weaponRow: { acts, cells: [], count: "" },
    mapTag,
    art: {
      img: ownImage(strike.item?.img), icon: "fa-solid fa-hand-fist", color: "var(--ah-k-weapon)", loaded: loadedArt,
      big: "", small: ready ? "" : L(P(empty ? "NotLoaded" : "NotWielded")),
      artline: artLine(costOf(action, selections), (strike.item?.system?.traits?.value ?? []).map(traitLabel)),
      nums: null, views: view.tabs,
      rows: view.current === "attack" ? { title: L("ARCHUD.ActionHud.AttackRoll.Roll"), rows: [...hitRows.map(row => ({ ...row, cls: "" })), { label: L("ARCHUD.ActionHud.AttackRoll.Total"), value: signed(total), cls: "fin" }] } : null
    },
    groups,
    loadedRow,
    summary: "",
    desc: strikeRulesText(strike.item),
    rules: strikeRules(strike.item),
    out,
    foot: verb
  };
}

/* ---------- spells ---------- */

/** Range, area (with Move and Remove once it's placed), targets when there's no area, and damage. */
function spellStats(spell, { shape, placed, damageText, targets, heals = false }) {
  const system = spell?.system ?? {};
  const tiles = [];
  const range = String(system.range?.value ?? "").trim();
  if (range) {
    const feet = range.match(/(\d+)\s*(?:feet|foot|ft)/i);
    tiles.push({ key: "range", icon: "fa-solid fa-ruler", value: feet ? `${feet[1]} ft` : titleCase(range), unit: feet ? L(P("RangeWord")) : "", title: L(P("Range")) });
  }
  if (shape) tiles.push({ key: "area", icon: "fa-solid fa-circle-dot", value: `${shape.value} ft`, unit: (() => { const key = `PF2E.Area.Shape.${shape.type}`; const label = L(key); return label === key ? String(shape.type ?? "") : label; })(), title: L(P("Area")), placed });
  else if (targets) tiles.push({ key: "targets", icon: "fa-solid fa-crosshairs", value: targets, unit: "", title: L(P("Stat.Targets")) });
  if (damageText) {
    const [first, ...rest] = damageText.split(" + ");
    const space = first.lastIndexOf(" ");
    if (heals) tiles.push({ key: "damage", icon: "fa-solid fa-heart", value: space > 0 ? first.slice(0, space) : first, unit: L(P("Healing")), title: L(P("Healing")) });
    else tiles.push({ key: "damage", icon: DAMAGE_ICONS[(first.slice(space + 1) || "").toLowerCase()] ?? "fa-solid fa-burst", value: space > 0 ? first.slice(0, space) : first, unit: [space > 0 ? first.slice(space + 1) : "", ...rest].filter(Boolean).join(" + "), title: L(P("Damage")) });
  }
  return tiles.length ? tiles : null;
}

/** What tells a spell variant apart: "vs. Living" from "Heal (vs. Living)", else its area or range. */
/** How a spell variant tells itself apart: an icon, one word, and its distance ("Living", 30 ft). */
const AREA_ICONS = Object.freeze({ emanation: "fa-solid fa-circle-dot", burst: "fa-solid fa-burst", cone: "fa-solid fa-play", line: "fa-solid fa-grip-lines", cylinder: "fa-solid fa-circle-dot", cube: "fa-solid fa-square", square: "fa-solid fa-square" });
function variantLook(spell, variant) {
  const name = variantName(spell, variant).replace(/^vs\.?\s+/i, "").trim();
  const area = variant?.system?.area;
  const range = String(variant?.system?.range?.value ?? "").trim();
  const feet = rangeFeet(range);
  const capital = text => String(text).replace(/^./, c => c.toUpperCase());
  const keyword = text => /undead/i.test(text) ? "fa-solid fa-skull" : /living/i.test(text) ? "fa-solid fa-heart-pulse" : /touch/i.test(text) ? "fa-solid fa-hand" : "";
  if (area?.value && /^\d+\s*(ft|feet|foot)/i.test(name)) {
    const key = `PF2E.Area.Shape.${area.type}`;
    const shape = L(key) === key ? String(area.type ?? "") : L(key);
    return { label: capital(shape), sub: `${area.value} ft`, icon: AREA_ICONS[area.type] ?? "fa-solid fa-circle-dot" };
  }
  if (area?.value) return { label: capital(name), sub: `${area.value} ft`, icon: keyword(name) || AREA_ICONS[area.type] || "fa-solid fa-circle-dot" };
  if (/touch/i.test(range)) return { label: capital(name || "Touch"), sub: "", icon: keyword(name) || "fa-solid fa-hand" };
  return { label: capital(name), sub: feet ? `${feet} ft` : "", icon: keyword(name) || "fa-solid fa-crosshairs" };
}

function variantName(spell, variant) {
  const name = String(variant?.name ?? "");
  const base = String(spell?.name ?? "");
  const rest = (name.startsWith(base) ? name.slice(base.length) : name).trim().replace(/^\((.*)\)$/, "$1").trim();
  if (rest && rest !== base) return rest;
  const area = variant?.system?.area;
  if (area?.value) {
    const key = `PF2E.Area.Shape.${area.type}`;
    const shape = L(key);
    return `${area.value} ft ${shape === key ? String(area.type ?? "") : shape}`.trim();
  }
  const range = String(variant?.system?.range?.value ?? "").trim();
  return range ? titleCase(range) : name;
}

function spellComposer(owner, action, state, env) {
  const selections = state.selections ?? {};
  const options = action.castOptions ?? [];
  const option = chosenCastOption(action, selections);
  const spell = owner?.spellcasting?.collections?.get?.(action.entryId)?.get?.(action.spellId) ?? owner?.items?.get?.(action.spellId);
  const entry = owner?.spellcasting?.get?.(action.entryId);
  const statistic = entry?.statistic ?? null;
  const ranks = [...new Set(options.map(entryOption => entryOption.rank))].sort((a, b) => a - b);
  const slotsAt = rank => options.filter(entryOption => entryOption.rank === rank && Number.isInteger(entryOption.slotId));
  const preparedAt = slotsAt(option?.rank);
  const levelRow = (ranks.length > 1 || preparedAt.length) && !action.isCantrip ? {
    caption: L("ARCHUD.ActionHud.Spell.Level"),
    levels: ranks.map(rank => ({ value: rank, active: rank === option?.rank, disabled: !options.some(entryOption => entryOption.rank === rank && entryOption.usable) })),
    cost: costOf(action, selections),
    mana: preparedAt.length ? `${preparedAt.filter(entryOption => entryOption.usable).length}/${preparedAt.length}` : option?.uses ? `${option.uses.value}/${option.uses.max}` : option?.focusCost ? `${option.focusCost}` : "",
    unit: preparedAt.length ? L(P("PreparedLeft")) : option?.uses ? L("ARCHUD.ActionHud.Pools.usesLeft") : option?.focusCost ? L("ARCHUD.ActionHud.Pools.Short.focus") : "",
    pips: preparedAt.length ? preparedAt.map(entryOption => ({ on: entryOption.usable })) : null
  } : null;
  const groups = [];
  const atRank = options.filter(entryOption => entryOption.rank === option?.rank);
  // Prepared copies of the same spell at one rank are interchangeable, so show how many are left instead of a slot picker.
  const prepared = atRank.filter(entryOption => Number.isInteger(entryOption.slotId));
  if (atRank.length > 1 && prepared.length !== atRank.length) {
    groups.push(pickGroup("slot", L(P("SlotCaption")), "castOption", atRank.map(entryOption => ({
      value: entryOption.index, label: entryOption.label, icon: "fa-solid fa-scroll", locked: !entryOption.usable, sub: entryOption.expended ? L(P("Expended")) : ""
    })), option?.index));
  }
  const variants = spellVariants(spell);
  const chosenVariant = variants.find(entry => entry.id === selections.overlay) ?? variants[0] ?? null;
  const variantActions = chosenVariant ? spellVariantActions(chosenVariant.spell) : null;
  const picks = chosenVariant ? { ...selections, overlay: chosenVariant.id, ...(variantActions ? { actions: variantActions } : {}) } : selections;
  // A spell's variants (Heal's one, two and three actions) as tags: the action glyph, then what sets the variant apart.
  if (variants.length > 1) {
    // Live round 7 (Emily: "easier to differentiate between spell variants - there shouldn't be the word variant"): no
    // caption; each variant is an icon and a word for what sets it apart (Touch, Living, Undead, Emanation), with its
    // action glyphs and distance under the word.
    groups.unshift(pickGroup("overlay", "", "overlay", variants.map(entry => {
      const actions = spellVariantActions(entry.spell);
      const look = variantLook(spell, entry.spell);
      return { value: entry.id, label: look.label, sub: look.sub, icon: look.icon, top: actions ? chevrons(actions) : null, cls: "pt-var", actions: actions || "", tooltip: entry.spell.name };
    }), chosenVariant?.id));
  }
  const variantCards = null;
  if (action.cost?.variable && !variants.length) {
    const chosen = resolvedCost(action, selections).actions;
    const choices = Array.from({ length: action.cost.max - action.cost.min + 1 }, (_, offset) => action.cost.min + offset);
    groups.push(pickGroup("actions", L(P("Actions")), "actions", choices.map(count => ({ value: count, label: String(count), icon: "fa-solid fa-diamond", tooltip: F(P(count === 1 ? "ActionCount" : "ActionsCount"), { count }) })), chosen));
  }
  // The variant picked decides the save, the area and whether it heals (Heal vs. Living has no save and only heals).
  const active = chosenVariant?.spell ?? spell;
  const defense = active?.system?.defense?.save?.statistic ?? null;
  const dc = statistic?.dc?.value;
  const summaryRows = spellSummary(spell);
  const view = views(state, [
    { id: "quick", label: "ARCHUD.ActionHud.Views.quick", icon: "fa-solid fa-image" },
    { id: "detail", label: "ARCHUD.ActionHud.Views.detail", icon: "fa-solid fa-list" }
  ]);
  const attackMod = action.attack && Number.isFinite(Number(statistic?.check?.mod ?? statistic?.mod)) ? number(statistic?.check?.mod ?? statistic?.mod) : null;
  const map = attackMod === null ? 0 : [0, -5, -10][mapIndex(env.ownerEconomy)];
  const traits = [...(spell?.system?.traits?.value ?? [])].slice(0, 6).map(titleCase).join(" · ");
  let footer = action.cost?.type === "long"
    ? { ...foot(owner, action, picks, { verb: P("Cast"), icon: "fa-solid fa-wand-magic-sparkles" }), hold: null }
    : foot(owner, action, picks, { verb: P("Cast"), icon: "fa-solid fa-wand-magic-sparkles" });
  if (spell) footer.secondary = sheetButton();
  // Rounds 7–12: the area as a v14 Template Region, the creatures in it, their saves and what each takes.
  const area = state.area ?? {};
  const shape = active?.system?.area?.value ? active.system.area : null;
  const placed = Boolean(area.regionId && globalThis.canvas?.scene?.regions?.get?.(area.regionId));
  const tokens = shape ? (placed ? regionTokens(area.regionId) : []) : (env.tokens ?? []);
  const basic = Boolean(active?.system?.defense?.save?.basic);
  const heals = spellHeals(active, tokens);
  const saveType = defense && defense !== "ac" ? defense : null;
  const saves = area.cast && saveType ? { ...(env.areaSaves ?? {}), ...(area.saves ?? {}) } : {};
  const damageText = String(env.spellDamage ?? "");
  const deals = Boolean(damageText) || Object.keys(spell?.system?.damage ?? {}).length > 0;
  const focusId = env.focusTokenId ?? null;
  const cards = tokens.length > 1 ? tokens.map((token, index) => {
    const deg = saves[token.id] ?? null;
    const amount = area.damage?.roll ? damageForTarget(token, area.damage.roll, saveType ? deg : "f", { basic }) : null;
    const ally = token.actor?.alliance && owner?.alliance ? token.actor.alliance === owner.alliance : Boolean(token.actor?.hasPlayerOwner);
    return {
      id: token.id, name: token.document?.name ?? token.name ?? token.actor?.name ?? "", img: token.document?.texture?.src ?? token.actor?.img ?? "",
      cls: `pt-sq${ally ? " ally" : ""}${(focusId ? token.id === focusId : index === 0) ? " on" : ""}`,
      hasDeg: Boolean(area.cast && saveType), degCls: `pt-deg ${deg ?? "none"}`, degLabel: saveLabel(deg),
      amount: amount === null || amount === undefined ? "" : String(amount),
      apply: amount === null || amount === undefined ? null : applyButton(token.id, heals ? -1 : saveType && basic ? SAVE_MULTIPLIER[deg ?? "f"] ?? 1 : 1, area.applied, heals)
    };
  }) : [];
  if (shape || area.cast) {
    const done = { label: L(P("Done")), icon: "fa-solid fa-check", action: "back", disabled: false, reason: "" };
    const rollIt = { label: L(P(heals ? "Healing" : "Damage")), icon: heals ? "fa-solid fa-heart" : "fa-solid fa-burst", action: "rollSpellDamage", disabled: false, reason: "" };
    if (shape && !placed && !area.cast) footer = { ...footer, primary: { label: L(P("PlaceArea")), icon: "fa-solid fa-bullseye", action: "placeArea", disabled: false, reason: "" } };
    else if (area.cast) footer = { chat: footer.chat, plan: false, hold: null, secondary: null, primary: deals && !area.damage ? rollIt : done };
  }
  return {
    kind: "spell", title: action.name,
    subtitle: [action.entryName, action.isCantrip ? L(P("Cantrip")) : action.isFocus ? L(P("Focus")) : F(P("Rank"), { rank: option?.rank ?? action.rank }), costText(action, picks)].filter(Boolean).join(" · "),
    chips: [
      attackMod === null ? null : { id: "hit", value: signed(attackMod + map), label: L(P("SpellAttack")), rows: [{ label: L(P("SpellAttack")), value: signed(attackMod) }, { label: L("ARCHUD.ActionHud.AttackRoll.MultiAttack"), value: map ? signed(map) : "0" }] },
      dc && defense ? { id: "dc", icon: "fa-solid fa-shield-halved", value: F(P("DC"), { dc }), label: defense ? (basic ? F(P("Basic"), { save: titleCase(defense) }) : titleCase(defense)) : "", tone: "" } : null,
      targetChip(env, { range: rangeFeet(active?.system?.range?.value) })
    ].filter(Boolean),
    levelRow,
    art: {
      img: ownImage(action.img), icon: "fa-solid fa-wand-magic-sparkles", color: "var(--ah-k-magic)",
      big: "", small: "",
      artline: artLine(costOf(action, picks), [entry?.tradition ? traitLabel(entry.tradition) : "", ...(spell?.system?.traits?.value ?? []).map(traitLabel)]),
      nums: null, views: view.tabs,
      rows: view.current === "detail" ? { title: L("ARCHUD.ActionHud.Views.detail"), rows: summaryRows.map(row => ({ label: row.label, value: row.value, cls: "" })) } : null
    },
    groups,
    // Spells with options show each option as a card; every spell shows its stats and text in the composer.
    variantCards,
    // The spell's numbers as an icon strip (range, area, damage), then its rules text (rounds 7–8).
    stats: spellStats(active, {
      shape, placed, damageText, heals,
      targets: spellSummary(chosenVariant?.spell ?? spell).find(row => row.label === "Targets")?.value ?? ""
    }),
    desc: summaryText(stripHtml(spell?.system?.description?.value, 2000)),
    rules: rulesBlocks(active?.system?.description?.value ?? spell?.system?.description?.value),
    // Several creatures: a card each. One: its save (click to roll or change it) and what it takes. None: the roll alone.
    out: spellOut({ cards, tokens, area, saves, saveType, basic, heals }),
    defaults: chosenVariant ? { overlay: chosenVariant.id, ...(variantActions ? { actions: String(variantActions) } : {}) } : null,
    summary: "",
    foot: footer
  };
}

/* ---------- PF2e basic and skill actions ---------- */

function statisticOptions(owner, action, target) {
  const isRecall = action.actionSlug === "recall-knowledge";
  const skills = owner?.skills ?? {};
  const slugs = isRecall ? [...RECALL_SKILLS, ...Object.entries(skills).filter(([, skill]) => skill?.lore).map(([slug]) => slug)] : action.statistics ?? [];
  const identifying = new Set(target?.type === "npc" ? target.identificationDCs?.skills ?? [] : []);
  return [...new Set(slugs)].map(slug => {
    const statistic = slug === "perception" ? owner?.perception : owner?.getStatistic?.(slug) ?? skills[slug] ?? null;
    const mod = Number(statistic?.mod ?? statistic?.check?.mod);
    return { slug, label: statistic?.label ?? titleCase(slug), mod: Number.isFinite(mod) ? mod : null, suggested: identifying.has(slug) && Boolean(globalThis.game?.user?.isGM) };
  }).filter(option => !isRecall || option.mod !== null);
}

/** Pictures for PF2e's basic and skill actions, which carry only the action-cost glyph as their image. */
const ACTION_ICONS = Object.freeze({
  "recall-knowledge": "fa-solid fa-brain", seek: "fa-solid fa-eye", "sense-motive": "fa-solid fa-eye", demoralize: "fa-solid fa-face-angry",
  feint: "fa-solid fa-masks-theater", "create-a-diversion": "fa-solid fa-masks-theater", trip: "fa-solid fa-person-falling", grapple: "fa-solid fa-hand-back-fist",
  shove: "fa-solid fa-hand", disarm: "fa-solid fa-hand-holding", reposition: "fa-solid fa-arrows-up-down-left-right", escape: "fa-solid fa-unlock",
  hide: "fa-solid fa-user-secret", sneak: "fa-solid fa-shoe-prints", "avoid-notice": "fa-solid fa-user-secret", stride: "fa-solid fa-person-running",
  step: "fa-solid fa-shoe-prints", "take-cover": "fa-solid fa-shield-halved", "raise-a-shield": "fa-solid fa-shield", "administer-first-aid": "fa-solid fa-kit-medical",
  "treat-wounds": "fa-solid fa-kit-medical", "treat-poison": "fa-solid fa-kit-medical", "treat-disease": "fa-solid fa-kit-medical", "battle-medicine": "fa-solid fa-kit-medical",
  aid: "fa-solid fa-handshake-angle", "point-out": "fa-solid fa-hand-point-right", interact: "fa-solid fa-hand-pointer", "tumble-through": "fa-solid fa-person-falling-burst",
  climb: "fa-solid fa-mountain", swim: "fa-solid fa-person-swimming", "high-jump": "fa-solid fa-person-running", "long-jump": "fa-solid fa-person-running",
  "force-open": "fa-solid fa-door-open", "pick-a-lock": "fa-solid fa-key", "disable-a-device": "fa-solid fa-screwdriver-wrench", steal: "fa-solid fa-sack-dollar",
  "palm-an-object": "fa-solid fa-hand-sparkles", "command-an-animal": "fa-solid fa-paw", perform: "fa-solid fa-music", "request": "fa-solid fa-comments",
  "make-an-impression": "fa-solid fa-comments", "gather-information": "fa-solid fa-comments", lie: "fa-solid fa-comment-slash", impersonate: "fa-solid fa-masks-theater",
  "decipher-writing": "fa-solid fa-scroll", "identify-magic": "fa-solid fa-wand-sparkles", "learn-a-spell": "fa-solid fa-book-open", craft: "fa-solid fa-hammer",
  repair: "fa-solid fa-hammer", "earn-income": "fa-solid fa-coins", subsist: "fa-solid fa-campground", "cover-tracks": "fa-solid fa-shoe-prints", track: "fa-solid fa-shoe-prints",
  "sense-direction": "fa-solid fa-compass", "drop-prone": "fa-solid fa-person-falling", stand: "fa-solid fa-person", crawl: "fa-solid fa-person-praying", ready: "fa-solid fa-hourglass-half",
  delay: "fa-solid fa-hourglass", "avert-gaze": "fa-solid fa-eye-slash", "arrest-a-fall": "fa-solid fa-parachute-box", "grab-an-edge": "fa-solid fa-hand", balance: "fa-solid fa-scale-balanced",
  maneuver: "fa-solid fa-feather", fly: "fa-solid fa-feather", burrow: "fa-solid fa-person-digging", mount: "fa-solid fa-horse", release: "fa-solid fa-hand", dismiss: "fa-solid fa-xmark",
  sustain: "fa-solid fa-hourglass-half", "seek-cover": "fa-solid fa-shield-halved", "squeeze": "fa-solid fa-arrows-left-right-to-line", "follow-the-expert": "fa-solid fa-person-walking-arrow-right"
});

function systemComposer(owner, action, state, env) {
  const selections = state.selections ?? {};
  const statistics = statisticOptions(owner, action, env.target);
  const best = options => [...options].sort((a, b) => number(b.mod) - number(a.mod))[0];
  const chosen = statistics.find(option => option.slug === selections.statistic)
    ?? best(statistics.filter(option => option.suggested)) ?? best(statistics) ?? null;
  const variants = action.variants ?? [];
  const groups = [];
  if (statistics.length > 1) {
    groups.push(pickGroup("statistic", L(P("Skill")), "statistic", statistics.map(option => ({
      value: option.slug, label: option.mod === null ? "—" : signed(option.mod), icon: option.suggested ? "fa-solid fa-star" : "fa-solid fa-dice-d20", sub: option.label,
      tooltip: option.suggested ? L(P("Suggested")) : ""
    })), chosen?.slug));
  }
  if (variants.length > 1) {
    groups.push(pickGroup("variant", L(P("Variant")), "variant", variants.map(variant => ({ value: variant.slug, label: variant.name, icon: "fa-solid fa-code-branch", top: variant.cost && /^[1-3]$/.test(String(variant.cost)) ? chevrons(variant.cost) : null })), selections.variant || variants[0]?.slug));
  }
  const map = action.attack ? [0, -5, -10][mapIndex(env.ownerEconomy)] : 0;
  const rolls = statistics.length > 0 || Boolean(action.statistics?.length);
  const mod = chosen?.mod === null || chosen?.mod === undefined ? chosen?.mod : number(chosen.mod) + bonusOf(selections);
  const isRecall = action.actionSlug === "recall-knowledge";
  const pf2e = globalThis.game?.pf2e?.actions?.get?.(action.actionSlug);
  // The DC to beat: Recall Knowledge's for the GM; otherwise the target's defense the action names (Demoralize → Will),
  // shown once the party knows it (Intel) or to the GM.
  const against = defenseDC(env, pf2e?.difficultyClass);
  const dc = isRecall ? (globalThis.game?.user?.isGM ? env.target?.identificationDCs?.standard?.dc : null) : against?.dc ?? null;
  const description = pf2e?.description ? L(pf2e.description) : "";
  let footer = foot(owner, action, { ...selections, statistic: chosen?.slug }, { verb: P("Use") });
  // PF2e's actions take extra modifiers and a secret roll from the HUD, but not fortune or misfortune.
  if (rolls) footer.rollBar = rollBar(selections, { fortune: false });
  if (isRecall && !env.token) footer.primary = { ...footer.primary, disabled: true, reason: L("ARCHUD.ActionHud.Shortcuts.NoScan") };
  // After the check (Live round 4): its result on the right, like a Strike's; Done is the next step, using it again beside it.
  const check = state.check ?? null;
  const out = check ? { kind: "check", card: checkOutcomeCard(owner, check) } : null;
  if (check) {
    const again = footer.primary;
    const canAgain = Boolean(again && !again.disabled);
    footer = { chat: footer.chat, plan: false, hold: null, secondary: null, rollBar: canAgain ? footer.rollBar : null,
      alt: canAgain ? { label: again.label, cost: again.cost, action: "useComposer" } : null,
      primary: { label: L(P("Done")), icon: "fa-solid fa-check", action: "back", disabled: false, reason: "" } };
  }
  return {
    kind: "action", title: action.name,
    subtitle: [L(`ARCHUD.ActionHud.Kinds.${hudKindOf(action)}`), isRecall ? L(P("Secret")) : "", costText(action, selections)].filter(Boolean).join(" · "),
    chips: [
      mod === null || mod === undefined ? null : { id: "hit", value: signed(number(mod) + map), label: chosen?.label ?? L(P("Check")), rows: [{ label: chosen.label, value: signed(chosen.mod) }, ...(action.attack ? [{ label: L("ARCHUD.ActionHud.AttackRoll.MultiAttack"), value: map ? signed(map) : "0" }] : []), ...bonusRow(selections)] },
      dc ? { id: "dc", icon: "fa-solid fa-shield-halved", value: F(P("DC"), { dc }), label: against?.label ?? "", tone: "" } : null,
      targetChip(env)
    ].filter(Boolean),
    art: {
      img: ownImage(action.img), icon: ACTION_ICONS[action.actionSlug] ?? "fa-solid fa-person-walking", color: `var(--ah-k-${hudKindOf(action)})`,
      big: "", small: "",
      artline: artLine(costOf(action, selections), (action.traits ?? pf2e?.traits ?? []).map(traitLabel)),
      nums: null, views: views(state, [{ id: "quick", label: "ARCHUD.ActionHud.Views.quick", icon: "fa-solid fa-image" }]).tabs, rows: null
    },
    groups,
    summary: "",
    desc: summaryText(stripHtml(description, 2000)),
    rules: rulesBlocks(description),
    out,
    mapTag: action.attack ? mapTagFor(env.ownerEconomy) : null,
    foot: footer
  };
}

/** A spell's outcome column (Live round 4–5). */
function spellOut({ cards, tokens, area, saves, saveType, basic, heals }) {
  if (cards.length) return { kind: "spell", cards };
  const one = tokens.length === 1 ? tokens[0] : null;
  const typeIcon = DAMAGE_ICONS[String(area.damage?.split ?? "").split(" ")[1]?.toLowerCase()] ?? "fa-solid fa-burst";
  if (one && area.cast && saveType && !heals) {
    const deg = saves[one.id] ?? null;
    const amount = area.damage?.roll ? damageForTarget(one, area.damage.roll, deg ?? "f", { basic }) : null;
    return { kind: "spell", card: {
      cls: `pt-ocard spell ${deg ?? "none"}`, degLabel: deg ? saveLabel(deg) : F(P("RollSave"), { save: L(P(`SaveName.${saveType}`)) }),
      saveBtn: { id: one.id, degree: deg ?? "" }, total: "",
      damage: area.damage ? { total: String(amount ?? area.damage.total), split: area.damage.split, icon: typeIcon, detail: area.damage.detail ?? null,
        applies: applyButtons(one.id, { suggest: basic ? SAVE_MULTIPLIER[deg ?? "f"] ?? 1 : 1, applied: area.applied, block: area.shieldBlock }) } : null
    } };
  }
  if (!area.damage) return null;
  return { kind: "spell", card: {
    cls: `pt-ocard spell ${heals ? "heal" : "dmg"}`, noHead: true,
    damage: { total: String(area.damage.total), split: heals ? L(P("Healing")) : area.damage.split, icon: heals ? "fa-solid fa-heart" : typeIcon, detail: area.damage.detail ?? null,
      applies: one ? applyButtons(one.id, { suggest: heals ? -1 : 1, applied: area.applied, heals, block: area.shieldBlock }) : null }
  } };
}

/** A basic save's share of the damage (PF2e: critical success none, success half, failure all, critical failure double). */
const SAVE_MULTIPLIER = Object.freeze({ cs: 0, s: 0.5, f: 1, cf: 2 });

/** The GM's button to apply rolled damage (or healing, multiplier −1) to one creature, as PF2e's chat card does. */
/**
 * PF2e's damage buttons under a result card (live round 7, "like the chat card"): Damage, Half, Double and Block, with
 * PF2e's own words and icons; the one that matches the result (a basic save's share) is the solid one. Healing: Heal.
 */
const APPLY_KINDS = Object.freeze([
  { kind: "full", multiplier: 1, label: "PF2E.DamageButton.FullShort", tip: "PF2E.DamageButton.FullContext", icon: "fa-solid fa-heart-crack" },
  { kind: "half", multiplier: 0.5, label: "PF2E.DamageButton.HalfShort", tip: "PF2E.DamageButton.HalfContext", icon: "fa-solid fa-heart-crack" },
  { kind: "double", multiplier: 2, label: "PF2E.DamageButton.DoubleShort", tip: "PF2E.DamageButton.DoubleContext", img: "systems/pf2e/icons/damage/double.svg" }
]);
function applyButtons(tokenId, { suggest = 1, applied = {}, heals = false, block = false } = {}) {
  if (!globalThis.game?.user?.isGM || !tokenId) return null;
  const done = applied?.[tokenId] ?? null;
  const word = (key, fallback) => { const text = L(key); return text && text !== key ? text : fallback; };
  if (heals) return [{ kind: "heal", action: "applyDamage", tokenId, multiplier: -1, suggested: true, done: Boolean(done),
    label: word("PF2E.DamageButton.HealingShort", "Heal"), tooltip: word("PF2E.DamageButton.HealingContext", "Apply Healing"), icon: done ? "fa-solid fa-check" : "fa-solid fa-heart-circle-plus" }];
  const buttons = APPLY_KINDS.map(entry => {
    const used = done === entry.kind || (done === true && entry.multiplier === suggest);
    return { kind: entry.kind, action: "applyDamage", tokenId, multiplier: entry.multiplier, suggested: entry.multiplier === suggest, done: used,
      label: word(entry.label, entry.kind), tooltip: word(entry.tip, entry.kind), icon: used ? "fa-solid fa-check" : entry.icon ?? "", img: used ? "" : entry.img ?? "" };
  });
  buttons.push({ kind: "block", action: "toggleShieldBlock", tokenId, on: Boolean(block), label: word("PF2E.DamageButton.ShieldBlockShort", "Block"),
    tooltip: word("PF2E.DamageButton.ShieldBlockContext", "Shield Block"), icon: "fa-solid fa-shield-blank" });
  return buttons;
}

function applyButton(tokenId, multiplier, applied = {}, heals = false) {
  if (!globalThis.game?.user?.isGM || !tokenId) return null;
  const done = Boolean(applied?.[tokenId]);
  return { tokenId, multiplier, done, icon: done ? "fa-solid fa-check" : heals ? "fa-solid fa-heart-circle-plus" : "fa-solid fa-heart-crack",
    label: L(P(done ? "Applied" : heals ? "ApplyHealing" : "ApplyDamage")) };
}

/** The result card's Hero Point button: reroll this check with PF2e's Hero Point reroll, while the player has one. */
function heroButton(messageId, actor) {
  const can = heroRerollable(messageId, actor);
  return can ? { label: F(P("HeroReroll"), { count: can.left }) } : null;
}

/** The MAP tag beside the key number (No MAP / MAP −5 / MAP −10) for an action with the attack trait. */
function mapTagFor(economy) {
  const index = mapIndex(economy);
  const penalty = [0, -5, -10][index];
  return { cls: `ah-map map-${index}`, text: penalty ? F(P("Map"), { value: String(penalty).replace("-", "−") }) : L(P("MapNone")) };
}

/** The target's DC for the defense a PF2e action names ("will", "reflex", "perception", "athletics"), if the viewer may see it. */
function defenseDC(env, statistic) {
  const actor = env.target ?? env.token?.actor ?? null;
  if (!actor || !statistic) return null;
  const slug = String(statistic);
  const saves = ["fortitude", "reflex", "will"];
  const known = Boolean(globalThis.game?.user?.isGM) || Boolean(env.presentation?.intel?.everything)
    || (saves.includes(slug) && Boolean(env.presentation?.saves?.find?.(save => save.key === slug)?.known));
  if (!known) return null;
  const stat = slug === "perception" ? actor.perception : saves.includes(slug) ? actor.saves?.[slug] : actor.skills?.[slug] ?? actor.getStatistic?.(slug);
  const dc = Number(stat?.dc?.value);
  if (!Number.isFinite(dc)) return null;
  const label = saves.includes(slug) ? L(P(`SaveName.${slug}`)) : stat?.label ?? titleCase(slug);
  return { dc, label };
}

/* ---------- feats, action items, consumables ---------- */

function itemComposer(owner, action, state, env) {
  const selections = state.selections ?? {};
  const item = owner?.items?.get?.(action.itemId);
  const traits = (action.traits ?? []).slice(0, 4).map(titleCase).join(" · ");
  return {
    kind: "action", title: action.name,
    subtitle: [L(`ARCHUD.ActionHud.Kinds.${hudKindOf(action)}`), costText(action, selections)].filter(Boolean).join(" · "),
    chips: [
      action.frequency?.max ? { id: "freq", icon: "fa-solid fa-hourglass-half", value: F(P("Uses"), { value: action.frequency.value, max: action.frequency.max }), label: L(P("Frequency")), tone: action.frequency.value ? "ok" : "bad" } : null,
      action.kind === "consumable" ? { id: "qty", icon: "fa-solid fa-boxes-stacked", value: F(P("Quantity"), { count: action.quantity }), label: "", tone: "" } : null,
      targetChip(env)
    ].filter(Boolean),
    art: {
      img: ownImage(action.img), icon: action.kind === "consumable" ? "fa-solid fa-flask" : "fa-solid fa-medal", color: `var(--ah-k-${hudKindOf(action)})`,
      big: "", small: "", artline: artLine(costOf(action, selections), (action.traits ?? []).map(traitLabel)),
      nums: null, views: views(state, [{ id: "quick", label: "ARCHUD.ActionHud.Views.quick", icon: "fa-solid fa-image" }]).tabs, rows: null
    },
    groups: [],
    summary: "",
    desc: summaryText(stripHtml(item?.system?.description?.value, 2000)),
    rules: rulesBlocks(item?.system?.description?.value),
    foot: { ...foot(owner, action, selections, { verb: P("Use") }), ...(item ? { secondary: sheetButton() } : {}) }
  };
}

/* ---------- defenses (self or target), with the GM's reveal switches ---------- */

const DAMAGE_GROUPS = Object.freeze([
  Object.freeze({ key: "physical", types: ["bludgeoning", "piercing", "slashing", "bleed"] }),
  Object.freeze({ key: "energy", types: ["acid", "cold", "electricity", "fire", "sonic", "force", "vitality", "void"] }),
  Object.freeze({ key: "other", types: ["mental", "poison", "spirit", "precision"] })
]);

function damageTypeLabel(type) {
  const key = globalThis.CONFIG?.PF2E?.damageTypes?.[type];
  return key ? L(key) : titleCase(type);
}

function defenseGrid(entries, complete) {
  const anyKnown = entries.length > 0 || IWR_KEYS.some(key => complete[key]);
  const value = type => {
    const matching = entries.filter(entry => entry.type === type);
    if (matching.some(entry => entry.category === "immunities")) return { text: L("ARCHUD.ActionHud.Defenses.Immune"), tone: "none" };
    const weak = Math.max(0, ...matching.filter(entry => entry.category === "weaknesses").map(entry => number(entry.value)));
    const resist = Math.max(0, ...matching.filter(entry => entry.category === "resistances").map(entry => number(entry.value)));
    if (weak || resist) {
      const net = resist - weak;
      return { text: net > 0 ? `−${net}` : net < 0 ? `+${-net}` : "±", tone: net > 0 ? "res" : net < 0 ? "weak" : "" };
    }
    const known = IWR_KEYS.every(key => complete[key]);
    return known ? { text: "", tone: "" } : { text: "?", tone: "unknown" };
  };
  return { known: anyKnown, rows: DAMAGE_GROUPS.map(group => ({
    key: group.key, label: L(`ARCHUD.ActionHud.DamageGroups.${group.key}`), group: { text: "", tone: "" },
    types: group.types.map(type => ({ key: type, label: damageTypeLabel(type), ...value(type) }))
  })) };
}

function defensesComposer(actor, state, env) {
  const self = state.subject !== "target";
  const presentation = env.presentation ?? {};
  const isGM = Boolean(globalThis.game?.user?.isGM);
  const subject = self ? actor : presentation.actor ?? null;
  const token = self ? actorToken(actor) : presentation.token ?? null;
  const unknown = "?";
  // Round 13 (Intel): the defenses as the header's key numbers; health, conditions and IWR as tag rows; the GM's reveal
  // switches as a row of toggles. Facts the party hasn't learned read "?" for players.
  let stats, iwrRows, health, level;
  if (self) {
    const iwr = immunitiesWeaknessesResistances(actor);
    stats = [{ key: "ac", value: armorClass(actor) }, ...SAVE_KEYS.map(key => ({ key, value: saveModifier(actor, key) }))].map(stat => ({ ...stat, known: stat.value !== null }));
    iwrRows = IWR_KEYS.map(key => ({ key, known: true, complete: true, entries: (iwr[key] ?? []).map(entry => ({ label: entry.label, value: entry.value, type: entry.type, known: true })) }));
    const hp = actor?.attributes?.hp ?? actor?.system?.attributes?.hp ?? null;
    health = hp?.max ? { exact: true, value: `${number(hp.value)}/${number(hp.max)}`, percent: Math.round(100 * Math.max(0, Math.min(1, number(hp.value) / number(hp.max)))), state: "" } : null;
    level = actor?.level ?? actor?.system?.details?.level?.value ?? null;
  } else {
    stats = [{ key: "ac", value: presentation.ac, known: presentation.ac !== null && presentation.ac !== undefined }, ...(presentation.saves ?? []).map(save => ({ key: save.key, value: save.value, known: save.known }))];
    const all = immunitiesWeaknessesResistances(subject);
    const stored = new Set(subject ? knownFacts(partyKey(null), creatureKey(subject)) : []);
    iwrRows = IWR_KEYS.map(key => {
      const view = presentation.iwr?.[key] ?? { known: false, complete: false, entries: [] };
      // The GM sees every entry, each marked by whether the party knows it; a player sees only what's known.
      const entries = isGM
        ? (all?.[key] ?? []).map(entry => ({ label: entry.label, value: entry.value, type: entry.type, fact: `${key}:${iwrSlug(entry.label)}`,
          known: stored.has(key) || [entry.label, entry.type, entry.applicationLabel].some(label => label && stored.has(`${key}:${iwrSlug(label)}`)) }))
        : (view.entries ?? []).map(label => ({ label, known: true }));
      return { key, known: isGM || view.known, complete: isGM || view.complete, entries };
    });
    const h = presentation.health ?? {};
    health = h.visible ? { exact: Boolean(h.exact), value: h.exact ? `${h.value}/${h.max}` : h.state ?? "", percent: h.percent ?? 0, state: h.exact ? h.state ?? "" : "", stateId: h.stateId ?? "" } : null;
    level = presentation.level;
  }
  const conditions = (self ? activeConditions(actor) : presentation.conditions ?? []).map(condition => ({ label: condition.value ? `${condition.name} ${condition.value}` : condition.name }));
  const statLabel = key => L(P(`Saves.${key}`));
  const chips = stats.map(stat => ({
    id: stat.key === "ac" ? "dc" : `stat-${stat.key}`, icon: stat.key === "ac" ? "fa-solid fa-shield-halved" : "",
    value: stat.known ? (stat.key === "ac" ? String(stat.value) : signed(stat.value)) : unknown, label: statLabel(stat.key), tone: stat.known ? "" : "unk"
  }));
  const reveal = !self && presentation.grantable ? INTEL_FACTS.map(fact => {
    const entry = presentation.facts?.find(item => item.id === fact.id);
    return { key: `fact:${fact.id}`, label: L(P(`Fact.${fact.id}`)), on: entry?.known === true, partial: entry?.known === "partial" };
  }) : null;
  const knownCount = reveal ? reveal.filter(item => item.on).length : 0;
  const iwrCaption = key => L(P(`IwrShort.${key}`));
  const rows = iwrRows.map(row => ({
    key: row.key, caption: iwrCaption(row.key),
    tags: row.entries.map(entry => ({ label: entry.label, cls: `${row.key}${entry.known ? " on" : ""}`, fact: isGM && !self ? entry.fact : "" })),
    none: row.known && row.complete && !row.entries.length, unknown: !row.known, partial: row.known && !row.complete
  }));
  const traits = (subject?.system?.traits?.value ?? []).slice(0, 4).map(traitLabel);
  const footer = { plan: false, hold: null, primary: null, secondary: null };
  if (!self && presentation.grantable) footer.secondary = { label: L(P("ResetIntel")), icon: "fa-solid fa-eraser", action: "resetIntel", disabled: false };
  if (!self && presentation.canRecall && env.shortcuts?.recall) footer.primary = { label: L(P("RecallKnowledge")), cost: chevrons(1), icon: "fa-solid fa-brain", action: "recall", disabled: false, reason: "" };
  else footer.primary = { label: L(P("Done")), icon: "fa-solid fa-check", action: "back", disabled: false, reason: "" };
  return {
    kind: "defenses", subject: self ? "self" : "target", title: self ? actor.name : presentation.name ?? L("ARCHUD.ActionHud.TargetPanel.None"),
    subtitle: "",
    chips,
    art: {
      img: subject ? actorArt(subject, token) : "", icon: "fa-solid fa-dragon", color: "var(--ah-c-armor)", big: "", small: "",
      artline: artLine(null, [level === null || level === undefined ? "" : self ? `${actor.class?.name ?? ""} ${level}`.trim() : F(P("Creature"), { level }), ...traits]),
      views: views(state, [{ id: "quick", label: "ARCHUD.ActionHud.Views.quick", icon: "fa-solid fa-image" }]).tabs, rows: null, nums: null
    },
    intel: { health, conditions, reveal, revealCount: reveal ? `${knownCount}/${reveal.length}` : "", rows, gm: isGM && !self },
    groups: [],
    foot: footer
  };
}

/* ---------- people and lists ---------- */

function memberComposer(member, env) {
  const party = env.party?.members?.find(entry => entry.id === member?.id);
  return {
    kind: "member", title: member?.name ?? "", subtitle: party?.status ?? "",
    chips: (party?.numbers ?? []).map(entry => ({ id: `n-${entry.key}`, icon: entry.key === "armor" ? "fa-solid fa-shield-halved" : "fa-solid fa-heart", value: String(entry.value), label: L(entry.short), tone: "" })),
    art: { img: actorArt(member, member?.getActiveTokens?.()[0]), icon: "fa-solid fa-user", color: "var(--ah-accent)", big: "", small: party?.status ?? "", nums: null,
      views: [{ id: "quick", label: "ARCHUD.ActionHud.Views.quick", icon: "fa-solid fa-image", active: true }], rows: null },
    memberRows: (party?.bars ?? []).filter(bar => bar.known),
    member: { id: member?.id, canOpen: Boolean(member?.isOwner), canTarget: Boolean(member?.getActiveTokens?.()[0]) },
    foot: { plan: false, hold: null, primary: null }
  };
}

/**
 * The party in the middle (board Round 36 · 3, Emily: "I like the #3 with the composer opening for the party list things
 * should still be pinnable as it is now"): a card per member in turn order; Sheet, Target and Pin on each.
 * Board Round 44 · 3 (Dec 4, Emily: "#3 looks good lets go with that"): no footer (Back is the way out: "the footer and done
 * button do not need to be there because there is already a back button"), no count or round in the header, cards the page's
 * full height with the hero's picture, name, class, Hero Points, conditions and HP, as many across as fit.
 */
function partyComposer(actor, env) {
  const cards = partyCards(actor, { pins: env.preferences?.partyPins ?? [] });
  // Dec 4, 16:54 (Emily: "get rid of the # heros - round number"): the header is the title alone
  return { kind: "party", title: L("ARCHUD.ActionHud.Party.Label"), subtitle: "", chips: [], partyCards: cards, foot: null };
}

const LIST_EMPTY = Object.freeze({ plan: "ARCHUD.ActionHud.Plan.Empty", held: "ARCHUD.ActionHud.Held.Empty" });

function listComposer(kind, entries, { title, subtitle, primary = null, secondary = null }) {
  return { kind, title, subtitle, chips: [], list: entries, empty: entries.length || !LIST_EMPTY[kind] ? "" : L(LIST_EMPTY[kind]), foot: { plan: false, hold: null, primary, secondary } };
}

/**
 * This turn as a table (Dec 1, Emily picked Round 18 C: "instead of MAP After - show 'Attack Penalty' and only show if an
 * attack penalty existed otherwise ----"): step, the action (and its weapon), its cost in PF2e's glyphs, the attack
 * penalty it was rolled at, its result, Undo to here. Older entries without those details work them out from the
 * economy before and after.
 */
function historyRow(record, index, history, env, state) {
  const before = record.economy ?? {};
  const after = history[index + 1]?.economy ?? env.ownerEconomy ?? before;
  const action = record.actionId ? env.actions?.find(entry => entry.id === record.actionId) : null;
  const strike = action?.kind === "strike";
  // Older entries: the action's own cost when it's known (a roll from the sheet between two entries didn't leave one).
  const known = !record.spent && action ? costOf(action) : null;
  const actions = record.spent ? Number(record.spent.actions) || 0 : record.type === "movement" ? Number(record.actionCost) || 0
    : known?.actions ? Number(known.count) || 0 : Math.max(0, (Number(before.actions) || 0) - (Number(after.actions) || 0));
  const reaction = record.spent ? Boolean(record.spent.reaction) : (Number(before.reactions) || 0) > (Number(after.reactions) || 0);
  const attacked = record.attack ?? ((Number(after.attacks) || 0) > (Number(before.attacks) || 0));
  const penalty = attacked ? (Number.isFinite(record.penalty) ? record.penalty : [0, -5, -10][Math.min(2, Number(before.attacks) || 0)]) : 0;
  const name = strike && record.actionName === action.name ? L(P("Strike")) : record.actionName;
  const item = record.item || (strike && name !== action.name ? action.name : "");
  const result = record.result?.degree ? { cls: record.result.degree, label: attacked ? attackLabel(record.result.degree) : saveLabel(record.result.degree), total: record.result.total ?? "" } : null;
  return {
    index, step: index + 1, name, item, img: record.img || action?.img || "", icon: record.type === "movement" ? "fa-solid fa-person-running" : "fa-solid fa-bolt",
    cost: actions ? { actions: true, count: actions } : reaction ? { reaction: true, count: 1 } : null,
    penalty: penalty ? String(penalty).replace("-", "−") : "", result,
    selected: state.historySelection?.includes(String(index)) ?? false, selectable: record.type !== "movement" && Boolean(record.actionId)
  };
}

/** A condition's PF2e text as plain words: inline links keep their label, other inline tags go. */
export function conditionText(html) {
  return String(html ?? "")
    .replace(/@[A-Za-z]+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/@[A-Za-z]+\[[^\]]*\]/g, "")
    .replace(/<\/(p|li|h\d)>/gi, " ").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

/**
 * Every condition on a creature (Dec 1, Emily: "conditions hover should allow you to move thouse mose over and mess with
 * the menu - clicking should open B"): its picture, name, value with − and + (for whoever owns it), PF2e's text and a
 * remove button; an Add row for any other condition.
 */
function conditionsComposer(actor, state) {
  if (!actor) return null;
  const canEdit = Boolean(actor.isOwner);
  const rows = activeConditions(actor).map(condition => {
    const item = actor.items?.get?.(condition.id);
    return { ...condition, valued: condition.value !== null && condition.value !== undefined, text: conditionText(item?.system?.description?.value || item?.description || globalThis.game?.pf2e?.ConditionManager?.getCondition?.(condition.slug)?.description), canEdit: canEdit && Boolean(item), focus: condition.id === state.conditionId };
  });
  const have = new Set(rows.filter(row => !row.valued).map(row => row.slug));
  const all = [...(globalThis.game?.pf2e?.ConditionManager?.conditions?.values?.() ?? [])]
    .filter(condition => condition?.slug && !have.has(condition.slug)).map(condition => ({ slug: condition.slug, name: condition.name }))
    .filter((entry, index, list) => list.findIndex(other => other.slug === entry.slug) === index).sort((a, b) => a.name.localeCompare(b.name));
  return {
    kind: "conditions", subject: state.subject || "self", tokenId: state.tokenId ?? "", title: L(P("Conditions.Title")), subtitle: actor.name, chips: [], conditionRows: rows, conditionAdd: canEdit && all.length ? { choices: all } : null,
    list: [], empty: rows.length ? "" : L(P("Conditions.None")),
    foot: { plan: false, hold: null, secondary: null, primary: { label: L(P("Done")), icon: "fa-solid fa-check", action: "back", disabled: false, reason: "" } }
  };
}

function historyComposer(state, env) {
  const rows = env.history.map((record, index, all) => historyRow(record, index, all, env, state));
  const selected = rows.filter(entry => entry.selected && entry.selectable).length;
  return { ...listComposer("history", [], {
    title: L("ARCHUD.ActionHud.History.Title"), subtitle: "",
    secondary: { label: L("ARCHUD.ActionHud.History.Save"), icon: globalThis.CONFIG?.Macro?.sidebarIcon ?? "fa-solid fa-code", action: "saveMacro", disabled: !selected },
    primary: { label: L("ARCHUD.ActionHud.History.UndoLast"), icon: "fa-solid fa-rotate-left", action: "undoLast", disabled: !rows.length }
  }), historyRows: rows, empty: "" };
}

function planComposer(state, env) {
  const entries = env.planned.map((entry, index) => {
    const action = env.actions.find(candidate => candidate.id === entry.actionId);
    const reload = entry.selections?.reload ? Math.max(0, Number(entry.selections.reload) || 1) : null;
    const name = reload !== null ? F(P("ReloadLabel"), { weapon: action?.name ?? "" }) : action?.name ?? entry.actionId;
    return { id: entry.id, step: index + 1, name, icon: reload !== null ? "fa-solid fa-arrows-rotate" : "fa-solid fa-list-check",
      cost: reload !== null ? { actions: true, count: reload } : action ? costOf(action, entry.selections) : null, missing: !action,
      targets: entry.targets.map(target => target.name).join(", ") };
  });
  const total = entries.reduce((sum, entry) => sum + (entry.cost?.actions ? entry.cost.count : 0), 0);
  return listComposer("plan", entries, {
    title: L("ARCHUD.ActionHud.Plan.Title"), subtitle: F(P(total === 1 ? "ActionCount" : "ActionsCount"), { count: total }),
    secondary: { label: L("ARCHUD.ActionHud.Plan.Clear"), icon: "fa-solid fa-trash", action: "clearPlan", disabled: !entries.length },
    primary: { label: L("ARCHUD.ActionHud.Plan.Run"), icon: "fa-solid fa-play", action: "runPlan", disabled: !entries.length || !env.turn?.yours }
  });
}

function heldComposer(env) {
  const entries = env.held.map(entry => ({ id: entry.id, name: entry.name, icon: "fa-solid fa-hand", img: entry.img,
    trigger: L(`ARCHUD.ActionHud.Hold.Triggers.${entry.trigger}`), cost: { reaction: true, count: 1 }, held: true }));
  return listComposer("held", entries, { title: L("ARCHUD.ActionHud.Held.Title"), subtitle: L("ARCHUD.ActionHud.Held.Subtitle") });
}

const HOLD_ICONS = Object.freeze({ enemyNear: "fa-solid fa-person-walking-arrow-right", targetMoves: "fa-solid fa-arrows-left-right", allyCalls: "fa-solid fa-bullhorn", foeAttacks: "fa-solid fa-hand-fist" });

/** Ready: the same composer with the triggers on top. 2 actions now; the readied action fires with the reaction. */
function holdComposer(base, state) {
  const trigger = HOLD_TRIGGERS.includes(state.selections?.holdTrigger) ? state.selections.holdTrigger : HOLD_TRIGGERS[0];
  return {
    ...base, holding: true,
    subtitle: F("ARCHUD.ActionHud.Hold.Subtitle", { count: HOLD_COST }),
    groups: [pickGroup("trigger", L("ARCHUD.ActionHud.Hold.Until"), "holdTrigger", HOLD_TRIGGERS.map(id => ({ value: id, label: L(`ARCHUD.ActionHud.Hold.Triggers.${id}`), icon: HOLD_ICONS[id] })), trigger)],
    foot: { plan: false, hold: null, secondary: { label: L("ARCHUD.ActionHud.Hold.Cancel"), icon: "fa-solid fa-xmark", action: "cancelHold" },
      primary: { label: F("ARCHUD.ActionHud.Hold.Confirm", { now: HOLD_COST, aside: 0 }), icon: "fa-solid fa-hand", action: "confirmHold", disabled: false, reason: "" } }
  };
}

/* ---------- a macro: what it does before it runs (Dec 7, Emily: "opening a macro should open the composer and show what it does") ---------- */

const escapeText = text => String(text).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]);

/** A PF2e hotbar macro's item or Strike, read from its script ("game.pf2e.rollItemMacro(…)", "game.pf2e.rollActionMacro({…})"). */
export function pf2eMacroStep(command, actor) {
  const text = String(command ?? "");
  const strike = text.match(/rollActionMacro\(\s*\{[^}]*\bitemId:\s*["']([^"']+)["'][^}]*\bslug:\s*["']([^"']+)["']/);
  if (strike) return { id: `strike:${strike[1]}:${strike[2]}`, name: "", kind: "strike", selections: {} };
  const used = text.match(/rollItemMacro\(\s*["']([^"']+)["']/);
  if (!used) return null;
  const item = used[1].includes(".") ? globalThis.fromUuidSync?.(used[1]) ?? null : actor?.items?.get?.(used[1]) ?? null;
  return item ? { item, id: "", name: item.name, kind: "", selections: {} } : null;
}

/** The action a macro step stands for on this character, and what it was set to (the skill, the spell's rank). */
function macroRow(step, action, index, actor) {
  const strike = (action?.kind ?? step.kind) === "strike";
  const picks = step.selections ?? {};
  const skill = picks.statistic ? actor?.skills?.[picks.statistic]?.label ?? titleCase(picks.statistic) : "";
  const rank = (action?.kind ?? step.kind) === "spell" && step.cast?.rank ? F(P("Rank"), { rank: step.cast.rank }) : "";
  return {
    step: index + 1, img: ownImage(action?.img), icon: ACTION_ICONS[action?.actionSlug] ?? "fa-solid fa-bolt",
    name: strike ? L(P("Strike")) : action?.name ?? step.name, item: strike ? action?.name ?? step.name : skill || rank,
    cost: action ? costOf(action, picks) : null, missing: !action,
    why: action ? "" : F("ARCHUD.ActionHud.Macro.NotOn", { actor: actor?.name ?? "" })
  };
}

/* ---------- a macro's edit mode (Dec 7, board Round 61: "start with A then edit with B", "New", rows that drag whole) ---------- */

/** A step's choices as the table reads them: the skill with its modifier, the damage type, the rank, the roll's toggles. */
function stepSummary(step, action, actor) {
  const picks = step.selections ?? {};
  const parts = [];
  if (picks.statistic) {
    const stat = picks.statistic === "perception" ? actor?.perception : actor?.skills?.[picks.statistic];
    const mod = Number(stat?.mod ?? stat?.check?.mod);
    parts.push({ num: Number.isFinite(mod) ? signed(mod) : "", text: stat?.label ?? titleCase(picks.statistic) });
  }
  if (picks.versatile) parts.push({ text: titleCase(picks.versatile) });
  if ((action?.kind ?? step.kind) === "spell" && step.cast?.rank) parts.push({ text: F(P("Rank"), { rank: step.cast.rank }) });
  if (picks.overlay) {
    const variant = (action?.variants ?? action?.overlays ?? []).find?.(entry => entry?.id === picks.overlay || entry?.value === picks.overlay);
    if (variant?.name ?? variant?.label) parts.push({ text: variant.name ?? variant.label });
  }
  if (Number(picks.bonus)) parts.push({ text: signed(Number(picks.bonus)) });
  const toggles = [];
  if (picks.secret) toggles.push({ icon: "fa-solid fa-eye-slash", label: L("ARCHUD.ActionHud.Macro.Secret") });
  if (picks.twice === "keep-higher") toggles.push({ icon: "fa-solid fa-clover", label: L("ARCHUD.ActionHud.Macro.Fortune") });
  if (picks.twice === "keep-lower") toggles.push({ icon: "fa-solid fa-cloud-rain", label: L("ARCHUD.ActionHud.Macro.Misfortune") });
  return { parts, toggles };
}

const PICK_KINDS = [["all", null], ["strikes", ["strike"]], ["actions", ["system-action", "item-action", "action"]], ["spells", ["spell"]], ["items", ["consumable"]]];

/** New: the character's actions to add, by kind (search filters them in place). */
function macroPicker(actions, edit) {
  const pool = actions.filter(action => action.kind !== "macro");
  const kinds = PICK_KINDS.map(([id, list]) => ({ id, label: L(`ARCHUD.ActionHud.Macro.Kind.${id}`), count: list ? pool.filter(action => list.includes(action.kind)).length : pool.length, on: (edit.kind ?? "all") === id }))
    .filter(kind => kind.id === "all" || kind.count);
  const list = PICK_KINDS.find(([id]) => id === (edit.kind ?? "all"))?.[1] ?? null;
  const query = String(edit.query ?? "").trim().toLowerCase();
  const items = pool.filter(action => !list || list.includes(action.kind)).map(action => ({
    id: action.id, name: action.name, img: ownImage(action.img), icon: ACTION_ICONS[action.actionSlug] ?? "fa-solid fa-bolt",
    cost: costOf(action, {}), search: String(action.name ?? "").toLowerCase(), hidden: Boolean(query) && !String(action.name ?? "").toLowerCase().includes(query)
  }));
  return { query: edit.query ?? "", kinds, items, placeholder: L("ARCHUD.ActionHud.Search") };
}

/** The picked step's own rows, as its composer has them (no Multi-attack: a macro strikes at the MAP so far; no abilities: those are the character's, not the step's). */
function macroStepView(actor, step, action, env) {
  if (!action) return null;
  const view = buildComposer(actor, { composer: { kind: "action", actionId: action.id, selections: { ...(step.selections ?? {}) }, sub: "strike" } }, env);
  if (!view) return null;
  return {
    actionId: action.id, kind: view.kind ?? "",
    groups: (view.groups ?? []).filter(group => !["map", "abilities"].includes(group.id)),
    levelRow: view.levelRow ?? null, variantCards: view.variantCards ?? [], rollBar: view.foot?.rollBar ?? null
  };
}

function macroEditView(actor, macro, edit, env) {
  const actions = env.actions ?? [];
  const found = resolveSteps(actor, edit.steps, actions);
  const picked = edit.adding ? null : edit.pick ?? null;
  const rows = edit.steps.map((step, index) => {
    const row = macroRow(step, found[index], index, actor);
    const summary = stepSummary(step, found[index], actor);
    const sub = [row.name === L(P("Strike")) ? row.item : "", ...summary.parts.map(part => [part.num, part.text].filter(Boolean).join(" ")), ...summary.toggles.map(toggle => toggle.label)].filter(Boolean).join(" · ");
    return { ...row, index, on: index === picked, sum: summary.parts, toggles: summary.toggles, sub };
  });
  const step = picked !== null ? macroStepView(actor, edit.steps[picked], found[picked], env) : null;
  return {
    split: picked !== null || Boolean(edit.adding), rows, adding: Boolean(edit.adding), next: rows.length + 1,
    picker: edit.adding ? macroPicker(actions, edit) : null, step,
    labels: { new: L("ARCHUD.ActionHud.Macro.New"), remove: L("ARCHUD.ActionHud.Macro.Remove"), choices: L("ARCHUD.ActionHud.Macro.Choices"), action: L("ARCHUD.ActionHud.History.Action"), cost: L("ARCHUD.ActionHud.History.Cost") }
  };
}

function macroComposer(actor, state, env) {
  const macro = globalThis.game?.macros?.get?.(state.macroId);
  if (!macro) return null;
  const history = macro.flags?.[MODULE_ID]?.history;
  const pf2e = history ? null : pf2eMacroStep(macro.command, actor);
  const steps = history?.steps ?? (pf2e ? [pf2e] : []);
  const actions = env.actions ?? [];
  const found = pf2e?.item ? [actions.find(action => [action.itemId, action.spellId].includes(pf2e.item.id)) ?? null] : resolveSteps(actor, steps, actions);
  const rows = steps.map((step, index) => macroRow(step, found[index], index, actor));
  const total = rows.reduce((sum, row) => sum + (row.cost?.actions ? row.cost.count : 0), 0);
  const item = pf2e?.item ?? (pf2e ? actor?.items?.get?.(found[0]?.itemId) : null);
  const rules = item ? rulesBlocks(item.system?.description?.value) : [];
  const rulesOpen = rules.length ? state.rulesOpen ?? true : false;
  const editable = Boolean(history) && macro.isOwner !== false;
  const edit = editable && state.macroEdit ? macroEditView(actor, macro, state.macroEdit, env) : null;
  const sheet = macro.isOwner === false ? null : { action: "editMacro", icon: "fa-solid fa-file-lines", label: L(P("Sheet")) };
  const pen = editable ? { on: Boolean(edit), label: L("ARCHUD.ActionHud.Macro.Edit") } : null;
  return {
    // A picked step's rows look as in its own composer (its kind's class: k-action, k-weapon…).
    kind: "macro", stepKind: edit?.step?.kind ?? "", title: macro.name, subtitle: "", chips: [], macroEdit: edit,
    art: { img: ownImage(macro.img) || ownImage(item?.img), icon: globalThis.CONFIG?.Macro?.sidebarIcon ?? "fa-solid fa-code", color: "var(--pf-blue)", big: "", small: "", artline: "", nums: null, views: views(state, [{ id: "quick", label: "ARCHUD.ActionHud.Views.quick", icon: "fa-solid fa-image" }]).tabs, rows: null },
    groups: [], macroRows: edit ? [] : rows,
    // Any other macro: its script (or a chat macro's text), as Foundry's macro window shows it.
    // Escaped here with its line breaks as &#10;: Handlebars indents every line a partial writes, inside <pre> too.
    code: steps.length ? "" : escapeText(String(macro.command ?? "").trim() || " ").replace(/\r?\n/g, "&#10;"),
    rules: rules.length ? rules : null, rulesOpen,
    foot: edit ? {
      plan: false, hold: null, secondary: sheet, edit: pen, rollBar: edit.step?.rollBar ?? null,
      cancel: { action: "macroCancel", label: L("ARCHUD.ActionHud.Macro.Cancel") },
      primary: { label: L("ARCHUD.ActionHud.Macro.Save"), icon: "fa-solid fa-check", action: "macroSave", cost: null, disabled: !edit.rows.length, reason: "" }
    } : {
      plan: false, hold: null, secondary: sheet, edit: pen,
      rules: rules.length ? { label: L(P("Rules")), on: rulesOpen } : null,
      primary: { label: L("ARCHUD.ActionHud.Macro.Run"), icon: "fa-solid fa-play", action: "runMacro", cost: total ? { actions: true, count: total } : null, disabled: macro.canExecute === false, reason: "" }
    }
  };
}

/* ---------- entry point ---------- */

export function buildComposer(actor, state, env) {
  const composer = state.composer ?? {};
  const kind = composer.kind;
  if (kind === "conditions") return conditionsComposer(composer.subject === "target" ? globalThis.canvas?.tokens?.get?.(composer.tokenId)?.actor ?? null : actor, composer);
  if (kind === "history") return historyComposer(composer, env);
  if (kind === "plan") return planComposer(composer, env);
  if (kind === "held") return heldComposer(env);
  if (kind === "defenses") return defensesComposer(actor, composer, env);
  if (kind === "member") return memberComposer(globalThis.game?.actors?.get?.(composer.memberId), env);
  if (kind === "party") return partyComposer(actor, env);
  if (kind === "macro") return macroComposer(actor, composer, env);
  const action = env.actions.find(entry => entry.id === composer.actionId);
  if (!action) return null;
  const owner = action.ownerActor ?? actor;
  const scoped = { ...env, owner };
  let view;
  if (action.kind === "strike") view = strikeComposer(owner, action, composer, scoped);
  else if (action.kind === "spell") view = spellComposer(owner, action, composer, scoped);
  else if (action.kind === "system-action") view = systemComposer(owner, action, composer, scoped);
  else view = itemComposer(owner, action, composer, scoped);
  if (!view) return null;
  if (composer.holding) view = holdComposer(view, composer);
  view.actionId = action.id;
  // The rules text sits behind a button in the footer (live round 7), so the composer's rows never run under it.
  if (view.rules?.length) {
    // A composer with nothing else in its body (Trip, Seek, an item to use) opens on its rules.
    const bare = !view.groups?.length && !view.stats && !view.weaponRow && !view.levelRow && !view.variantCards?.length
      && !view.ammoCards?.length && !view.facts && !view.loadedRow && !view.out && !view.intel;
    view.rulesOpen = composer.rulesOpen ?? bare;
    if (view.foot) view.foot.rules = { label: L(P("Rules")), on: view.rulesOpen };
  } else view.rules = null;
  endTurnFoot(view, composer, env);
  return view;
}

/**
 * Dec 4, 16:59 (Emily: "when there are no actions left - this should say end turn with the option like end turn via pop up
 * button"): on your turn with no actions left, the button that can't be used (Strike, Use, Cast) becomes End turn, split like
 * the All tab's, with a caret whose menu holds Undo last and the action itself (greyed, with why).
 */
function endTurnFoot(view, composer, env) {
  const primary = view.foot?.primary;
  if (!primary?.disabled || primary.action !== "useComposer" || !env.turn?.canEnd || env.economy?.actions?.left !== 0) return;
  const menu = [
    { action: "undoLast", label: L("ARCHUD.ActionHud.History.UndoLast"), icon: "fa-solid fa-rotate-left", disabled: !env.counts?.history, why: "" },
    { action: "useComposer", label: [primary.label, view.title].filter(Boolean).join(" · "), icon: primary.icon, disabled: true, why: String(primary.reason ?? "").replace(/\.$/, "") }
  ];
  view.foot.endTurn = {
    verb: L("ARCHUD.ActionHud.Creature.NoActions"), label: L("ARCHUD.ActionHud.Turn.End"), menu, menuOpen: Boolean(composer.endMenu),
    menuTip: menu.filter(entry => !entry.disabled).map(entry => entry.label).join(", ") || primary.reason
  };
  view.foot.primary = null;
  // Ready takes two actions: greyed with the rest
  if (view.foot.hold) view.foot.hold = { ...view.foot.hold, disabled: true };
}

/** Damage formulas for the strike composer: PF2e builds them asynchronously, so the controller asks before rendering. */
export async function strikeFormulas(actor, action, selections = {}) {
  if (action?.kind !== "strike") return null;
  const owner = action.ownerActor ?? actor;
  const strike = findStrike(owner, action);
  const usage = strike ? strikeUsage(strike, selections) : null;
  if (!usage?.damage) return null;
  try {
    const [hit, crit] = await Promise.all([usage.damage({ getFormula: true }), usage.critical?.({ getFormula: true })]);
    return { hit: typeof hit === "string" ? hit : "", crit: typeof crit === "string" ? crit : "" };
  } catch (error) {
    console.warn("archud-pf2e | Could not read a strike's damage formula", error);
    return null;
  }
}


/** The composer's summary of a PF2e description (exported for tests). */
export const rulesSummary = html => summaryText(stripHtml(html, 2000));

/* ---------- the GM's creature panel: what the picked row does ---------- */

/** PF2e keeps a creature's stock abilities (Grab, Reactive Strike) as @Localize[…] in the description. */
function localized(html) {
  return String(html ?? "").replace(/@Localize\[([^\]]+)\]/g, (match, key) => globalThis.game?.i18n?.localize?.(key.trim()) ?? "");
}

/**
 * Dec 3 (Emily: "complaint with the all panel - there is no way to read what something does before using it"): the picked
 * row's PF2e text, in the Rules view's blocks. An ability: its description. A Strike: the attack's own text, what it does on
 * a hit (Grab, Knockdown: the creature's ability of that name) and what each of its traits means.
 */
export function creatureRowRules(actor, row) {
  if (!actor || !row) return [];
  const pf2e = globalThis.CONFIG?.PF2E ?? {};
  const slugOf = value => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  // One of PF2e's own actions (Trip, Seek): its text is the system's, not an item's.
  if (row.actionSlug) {
    const description = pf2eActions()?.get?.(row.actionSlug)?.description;
    return description ? rulesBlocks(L(description)) : [];
  }
  if (row.kind !== "strike") return rulesBlocks(localized(actor.items?.get?.(row.itemId)?.system?.description?.value));
  const item = actor.items?.get?.(String(row.id).split(":")[1]);
  const blocks = rulesBlocks(localized(item?.system?.description?.value));
  const abilities = [...(actor.itemTypes?.action ?? [])];
  for (const slug of item?.system?.attackEffects?.value ?? []) {
    const ability = abilities.find(entry => (entry.slug ?? slugOf(entry.name)) === slug || slugOf(entry.name) === slug);
    const name = ability?.name ?? (pf2e.attackEffects?.[slug] ? L(pf2e.attackEffects[slug]) : titleCase(String(slug).replace(/-/g, " ")));
    const text = rulesBlocks(localized(ability?.system?.description?.value));
    if (text.length) blocks.push({ head: name }, ...text);
    else blocks.push({ label: name, parts: [] });
  }
  for (const trait of item?.system?.traits?.value ?? []) {
    const base = String(trait).replace(/-(?:d?\d+|\d+d\d+)$/, "");
    const text = pf2e.traitsDescriptions?.[trait] ?? pf2e.traitsDescriptions?.[base];
    // (every natural attack is "unarmed": that says nothing about this Strike)
    if (!text || trait === "attack" || trait === "unarmed") continue;
    const label = pf2e.npcAttackTraits?.[trait] ?? pf2e.weaponTraits?.[trait] ?? pf2e.npcAttackTraits?.[base] ?? titleCase(String(trait).replace(/-/g, " "));
    blocks.push({ label: L(label), parts: [{ text: stripHtml(L(text), 400) }] });
  }
  return blocks;
}

/**
 * A Strike's result card: the degree and total, and once damage is rolled the total, its breakdown and the GM's apply
 * buttons. `holder` is whatever keeps the result: the composer's state, or the creature panel's last Strike.
 */
export function strikeOutcomeCard(owner, holder) {
  const result = holder?.result ?? null;
  if (!result) return holder?.check ? checkOutcomeCard(owner, holder.check) : null;
  return {
    cls: `pt-ocard ${result.degree ?? "none"}`, degLabel: attackLabel(result.degree), total: String(result.total), reroll: heroButton(result.messageId, owner),
    damage: result.damage ? { total: String(result.damage.total), split: result.damage.split, detail: result.damage.detail ?? null,
      applies: applyButtons(result.tokenId, { suggest: 1, applied: holder.applied, block: holder.shieldBlock }) } : null
  };
}

/** A PF2e action's check on the same card: the degree, the total and the DC it met. */
export function checkOutcomeCard(owner, check) {
  if (!check) return null;
  return { cls: `pt-ocard ${check.degree ?? "none"}`, degLabel: check.degree ? saveLabel(check.degree) : "", total: check.total === null ? "" : String(check.total),
    dc: check.dc === null || check.dc === undefined ? "" : F(P("DC"), { dc: check.dc }), damage: null, reroll: heroButton(check.messageId, owner) };
}
