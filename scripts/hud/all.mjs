/**
 * A character's All tab (design board Round 40; Emily, Dec 4: "implement all 4 make it a toggle in the module settings for
 * the player"): everything the character can do in one place — its Strikes, its own actions and reactions, PF2e's basic
 * and skill actions, its spells and items. Four layouts, picked per player in the module settings:
 *
 *  rows    the GM's creature panel for a character: categories on the left, one row each, the picked row opens on its text
 *  chips   rows for what is the character's own; PF2e's basic and skill actions as chips, one line per skill
 *  cards   the cards of the other tabs in one scroll, a heading per kind
 *  detail  a compact list on the left, what the picked one does on the right
 *
 * rows, chips and detail are picks: pick one, read it, then the footer's button uses it. A Strike rolls at the turn's
 * MAP and its damage follows a hit; an action with nothing to choose is used straight away and shows its check's result;
 * anything with a choice to make (Recall Knowledge's skill, a spell's rank, a weapon not in hand) opens as its card does.
 */
import { number, setting } from "./constants.mjs";
import { ALL_CATS, allCatOf } from "./catalog.mjs";
import { evaluateActionAvailability } from "./availability.mjs";
import { mapIndex } from "./economy.mjs";
import { findStrike } from "./execution.mjs";
import { bundleEnv, pf2eAction } from "./pf2e.mjs";
import { situationalReason } from "./requirements.mjs";
import { actionRow, conditionsView, endTurnButton, firstSentence, plainText, strikeRange, strikeTraits, traitView } from "./creature.mjs";
import { bundlePartViews, cardView } from "./projection.mjs";
import { openingBundle } from "./bundles.mjs";
import { formulaParts, strikeFormulas } from "./composers.mjs";

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const A = key => `ARCHUD.ActionHud.All.${key}`;
const C = key => `ARCHUD.ActionHud.Creature.${key}`;
const signed = value => (number(value) >= 0 ? `+${number(value)}` : `−${Math.abs(number(value))}`);

export const ALL_LAYOUTS = Object.freeze(["rows", "chips", "cards", "detail"]);
export const allLayout = () => {
  const layout = String(setting("playerAllLayout", "rows"));
  return ALL_LAYOUTS.includes(layout) ? layout : "rows";
};

const INDEX = Object.freeze([
  { id: "all", icon: "fa-solid fa-layer-group" },
  { id: "strikes", icon: "fa-solid fa-hand-fist" },
  { id: "actions", icon: "fa-solid fa-bolt" },
  { id: "reactions", icon: "fa-solid fa-rotate-left" },
  "hr",
  { id: "basic", icon: "fa-solid fa-person-walking" },
  { id: "skills", icon: "fa-solid fa-dice-d20" },
  { id: "spells", icon: "fa-solid fa-wand-magic-sparkles" },
  { id: "items", icon: "fa-solid fa-flask" },
  "hr",
  { id: "conditions", icon: "fa-solid fa-hourglass-half" }
]);
const MAP_STEPS = [0, -5, -10];

const typeLabel = type => type ? L(globalThis.CONFIG?.PF2E?.damageTypes?.[type] ?? type) || type : "";

/** PF2e writes a Strike's variants as "+9", "+4 (MAP -5)": the bonus at this attack, and its penalty. */
export function strikeNumbers(strike, economy) {
  const index = Math.min(mapIndex(economy), Math.max(0, (strike?.variants?.length ?? 1) - 1));
  const variant = strike?.variants?.[index];
  const label = String(variant?.label ?? "");
  const toNumber = text => Number(String(text).replace(/\s/g, "").replace("−", "-"));
  const map = label.match(/MAP\s*([+−-]?\s*\d+)/i)?.[1];
  // the bonus is the signed number that isn't the MAP's own
  const read = label.replace(/\(?\s*MAP\s*[+−-]?\s*\d+\s*\)?/i, " ").match(/([+−-]\s*\d+)/)?.[1];
  const base = number(strike?.totalModifier);
  const bonus = read ? toNumber(read) : base + (map ? -Math.abs(toNumber(map)) : number(variant?.penalty));
  const off = base - bonus;
  return { bonus, penalty: off > 0 ? `−${off}` : "" };
}

function damageViews(formula) {
  const parts = formulaParts(formula);
  if (!parts) return [];
  return [{ formula: parts.formula, icon: parts.icon, type: typeLabel(parts.type), plus: false },
    ...parts.extras.map(extra => ({ formula: extra.text, icon: extra.icon, type: typeLabel(extra.type), plus: true }))];
}

/** One thing the character can do, as a row: the creature panel's row shape plus what the chips, list and detail need. */
function rowOf(actor, action, hud, formulas) {
  const availability = evaluateActionAvailability({ actor, action, selections: {} });
  const blocked = !availability.available ? availability.reason : situationalReason(actor, action);
  const card = cardView(actor, action, 0, hud.rawEconomy);
  const row = {
    id: action.id, actionId: action.id, itemId: action.itemId ?? "", actionSlug: action.actionSlug ?? "", cat: allCatOf(action), name: action.name, kind: "open", direct: false,
    glyph: card.costRange ? null : card.cost, costRange: card.costRange ?? null, cost: card.costRange ? null : card.cost, nameCost: null,
    roll: "", rollTip: "", num: "", atk: false, damage: [], effect: "", effectTip: "", range: "", rangeUnit: "", rch: null, traits: [],
    blocked, waiting: Boolean(blocked), partOf: card.partOf ?? "", search: action.name.toLowerCase()
  };
  if (action.kind === "strike") {
    const strike = findStrike(actor, action);
    const area = ["area-fire", "auto-fire"].includes(strike?.type);
    const { bonus, penalty } = strikeNumbers(strike, hud.rawEconomy);
    const traits = strikeTraits(strike ?? {});
    row.kind = "strike";
    row.direct = action.ready !== false && action.canAttack !== false;
    row.roll = row.num = area ? "" : signed(bonus);
    row.atk = true;
    row.penalty = penalty;
    row.rollTip = penalty ? F(C("BonusTip"), { label: action.name, penalty }) : "";
    row.cost = area ? row.cost : null;
    row.damage = damageViews(formulas?.[action.id]?.hit);
    row.range = strikeRange(actor, strike?.item);
    row.rangeUnit = row.range ? "ft" : "";
    row.traits = traits.map(traitView);
    if (action.ready === false) { row.rch = { on: true, icon: "fa-regular fa-hand", label: L(A("NotDrawn")), tip: L(A("NotDrawnTip")) }; row.waiting = true; }
    row.search = `${action.name} ${row.traits.map(trait => trait.label).join(" ")}`.toLowerCase();
    return row;
  }
  if (action.kind === "item-action") {
    const item = actor.items?.get?.(action.itemId);
    const base = item ? actionRow(actor, item, globalThis.game?.combat ?? null) : null;
    row.kind = "use";
    row.direct = true;
    if (base) {
      Object.assign(row, { roll: base.roll, rollTip: base.rollTip, dc: base.dc, damage: base.damage, effect: base.effect, effectTip: base.effectTip, range: base.range, rangeUnit: base.rangeUnit,
        rch: base.rch, traits: base.traits, waiting: base.waiting || row.waiting, search: base.search });
      if (base.dc) { row.cost = null; row.nameCost = row.glyph; }
    }
    return row;
  }
  if (action.kind === "system-action") {
    const text = plainText(L(pf2eAction(action.actionSlug)?.description ?? ""));
    const slug = action.statistics?.length === 1 ? action.statistics[0] : "";
    const statistic = slug ? (slug === "perception" ? actor.perception : actor.skills?.[slug]) : null;
    const mod = Number(statistic?.mod ?? statistic?.check?.mod);
    const map = action.attack ? MAP_STEPS[Math.min(mapIndex(hud.rawEconomy), 2)] : 0;
    row.direct = !action.configurable;
    row.kind = row.direct ? "use" : "open";
    row.effect = firstSentence(text);
    row.effectTip = text;
    row.traits = (action.traits ?? []).filter(trait => trait !== "attack").map(traitView);
    row.atk = Boolean(action.attack);
    row.skill = slug;
    row.skillLabel = slug ? statistic?.label ?? L(`PF2E.Skill.${slug}`) : "";
    row.skillMod = Number.isFinite(mod) ? mod : null;
    if (Number.isFinite(mod)) {
      row.roll = row.num = signed(mod + map);
      row.mod = !(action.attack && map);
      row.rollTip = action.attack && map ? F(C("BonusTip"), { label: row.skillLabel, penalty: signed(map) }) : row.skillLabel;
      row.penalty = action.attack && map ? signed(map) : "";
      // the Roll column holds the modifier: a cost that isn't one action sits beside the name
      row.nameCost = row.glyph?.actions && row.glyph.count === 1 ? null : row.glyph;
      row.cost = null;
    }
    row.search = `${action.name} ${row.skillLabel} ${text}`.toLowerCase();
    return row;
  }
  // spells and items open as their cards do: there is a rank, a variant or a target to choose
  const item = actor.items?.get?.(action.itemId);
  const text = plainText(item?.system?.description?.value ?? "");
  row.effect = firstSentence(text);
  row.effectTip = text;
  row.traits = (action.traits ?? []).slice(0, 6).map(traitView);
  if (card.detail?.text) row.rch = { on: false, label: card.detail.text, tip: card.detail.text };
  if (action.kind === "spell") {
    const range = String(item?.system?.range?.value ?? "").match(/(\d+)\s*(?:feet|foot|ft)/i)?.[1] ?? "";
    row.range = range;
    row.rangeUnit = range ? "ft" : "";
  }
  row.search = `${action.name} ${text}`.toLowerCase();
  return row;
}

function safeRow(actor, action, hud, formulas) {
  try {
    return rowOf(actor, action, hud, formulas);
  } catch (error) {
    console.warn(`archud-pf2e | The All tab couldn't read ${action?.name}`, error);
    return { id: action.id, actionId: action.id, itemId: action.itemId ?? "", cat: allCatOf(action), name: action.name, kind: "open", direct: false, glyph: null, cost: null,
      damage: [], traits: [], effect: L("ARCHUD.ActionHud.Cards.Unreadable"), waiting: true, blocked: "", search: String(action.name).toLowerCase() };
  }
}

/** The character's actions the All tab lists, by category, what can be used now first. */
function rowsByCat(actor, hud, formulas) {
  const rows = Object.fromEntries(ALL_CATS.map(cat => [cat, []]));
  for (const action of hud.actions ?? []) {
    const cat = allCatOf(action);
    if (cat) rows[cat].push(safeRow(actor, action, hud, formulas));
  }
  for (const cat of ALL_CATS) rows[cat] = [...rows[cat].filter(row => !row.waiting), ...rows[cat].filter(row => row.waiting)];
  return rows;
}

/** Damage formulas for the character's Strikes (PF2e builds them asynchronously), keyed by action id. */
export async function allStrikeFormulas(actor, actions) {
  const strikes = (actions ?? []).filter(action => allCatOf(action) === "strikes");
  const found = await Promise.all(strikes.map(action => strikeFormulas(actor, action, {}).catch(() => null)));
  return Object.fromEntries(strikes.map((action, index) => [action.id, found[index]]));
}

const chipOf = (row, picked) => ({
  id: row.id, name: row.name, num: row.num, atk: row.atk && Boolean(row.penalty), cost: row.glyph?.actions && row.glyph.count === 1 ? null : row.glyph,
  on: row.id === picked?.id, off: row.waiting, tip: row.blocked || row.effect, search: row.search
});

/** PF2e's basic actions on one line, then a line per skill with its modifier (best first), then the actions any skill can roll. */
function chipLines(rows, cats, picked, economy) {
  const lines = [];
  if (cats.includes("basic") && rows.basic.length) lines.push({ key: "basic", label: L(A("Cat.basic")), mod: "", chips: rows.basic.map(row => chipOf(row, picked)) });
  if (cats.includes("skills")) {
    const groups = new Map();
    for (const row of rows.skills) {
      const key = row.skill || "";
      if (!groups.has(key)) groups.set(key, { key: key || "any", label: key ? row.skillLabel : L(A("AnySkill")), value: row.skillMod, mod: key && row.skillMod !== null ? signed(row.skillMod) : "", rows: [] });
      groups.get(key).rows.push(row);
    }
    const map = MAP_STEPS[Math.min(mapIndex(economy), 2)];
    const ordered = [...groups.values()].sort((a, b) => Number(a.key === "any") - Number(b.key === "any") || number(b.value) - number(a.value) || a.label.localeCompare(b.label));
    for (const group of ordered) {
      lines.push({ key: group.key, label: group.label, mod: group.mod, note: map && group.rows.some(row => row.atk && row.penalty) ? F(A("MapOnAttacks"), { penalty: signed(map) }) : "",
        chips: group.rows.map(row => chipOf(row, picked)) });
    }
  }
  for (const line of lines) line.picked = line.chips.some(chip => chip.on);
  return lines;
}

/**
 * Everything the rows, chips and detail layouts show, in the creature panel's context shape (the same template draws it).
 * `state.cat` is the picked category, `state.pick` the picked row; `formulas` come from allStrikeFormulas.
 */
export function playerAllContext(actor, state, hud, { layout = "rows", formulas = {} } = {}) {
  const economy = hud.economy ?? null;
  const rows = rowsByCat(actor, hud, formulas);
  const conditions = conditionsView(actor, economy);
  const counts = Object.fromEntries(ALL_CATS.map(cat => [cat, rows[cat].length]));
  counts.all = ALL_CATS.reduce((sum, cat) => sum + counts[cat], 0);
  counts.conditions = conditions.rows.length;
  const entries = INDEX.filter(entry => entry === "hr" || entry.id !== "spells" || counts.spells);
  const ids = entries.filter(entry => entry !== "hr").map(entry => entry.id);
  const cat = ids.includes(state.cat) ? state.cat : "all";
  const index = entries.map(entry => entry === "hr" ? { hr: true } : {
    ...entry, label: L(A(`Cat.${entry.id}`)), count: counts[entry.id] ?? 0, hasCount: true, on: entry.id === cat, none: !counts[entry.id] && entry.id !== "all"
  });
  const all = ALL_CATS.flatMap(key => rows[key]);
  const picked = all.find(row => row.id === state.pick) ?? null;
  const cats = cat === "all" ? ALL_CATS.filter(key => rows[key].length) : ALL_CATS.includes(cat) ? [cat] : [];
  const decorate = [];
  const view = row => {
    const copy = { ...row, on: row.id === picked?.id };
    if (copy.on) decorate.push(copy);
    return copy;
  };
  const section = key => ({ key, label: L(A(`Cat.${key}`)), rows: rows[key].map(view), sub: cat === "all" });

  let sections = [];
  if (layout === "chips") {
    const own = cats.filter(key => !["basic", "skills"].includes(key));
    sections = own.map(section);
    const lines = chipLines(rows, cats, picked, hud.rawEconomy);
    for (const line of lines) if (line.picked) decorate.push(line);
    if (lines.length) sections.push({ key: "standard", label: L(A(cats.includes("basic") && cats.includes("skills") ? "Standard" : `Cat.${cats.includes("basic") ? "basic" : "skills"}`)), rows: [], lines, sub: cat === "all" });
  } else if (layout !== "detail") sections = cats.map(section);

  // list + detail: a compact list on the left, the picked one on the right
  let detail = null;
  if (layout === "detail") {
    const item = row => ({ id: row.id, name: row.name, cost: row.glyph, num: row.num, atk: row.atk, on: row.id === picked?.id, off: row.waiting, search: row.search, tip: row.blocked || "" });
    let pick = null;
    if (picked) {
      let parts = [];
      try {
        const source = picked.itemId && picked.kind !== "strike" ? actor.items?.get?.(picked.itemId) ?? null : null;
        const bundle = setting("trackBundles", true) && (source || picked.actionSlug)
          ? openingBundle(actor, { item: source?.actionCost ? source : null, slug: picked.actionSlug, name: picked.name, movement: Boolean(setting("trackMovement", true)) }) : null;
        parts = bundle ? bundlePartViews(bundle, bundleEnv(actor)) : [];
      } catch { parts = []; }
      pick = { id: picked.id, name: picked.name, cost: picked.glyph, costRange: picked.costRange, traits: picked.traits, parts,
        roll: picked.num ? { value: picked.num, label: picked.kind === "strike" ? L(C("Col.roll")) : picked.skillLabel, penalty: picked.penalty ? F(A("Map"), { penalty: picked.penalty }) : "", atk: picked.atk } : null,
        damage: picked.damage, range: picked.range ? `${picked.range} ${picked.rangeUnit}` : "", uses: picked.rch, blocked: picked.blocked };
      decorate.push(pick);
    }
    detail = {
      filters: index.filter(entry => !entry.hr && entry.id !== "conditions"),
      groups: cats.map(key => ({ key, label: L(A(`Cat.${key}`)), items: rows[key].map(item), sub: cat === "all" })),
      pick, conditions: cat === "conditions" || conditions.rows.length ? { count: conditions.rows.length, on: cat === "conditions" } : null
    };
  }

  // The footer: the turn, then one split button for the pick.
  const step = mapIndex(hud.rawEconomy);
  const steps = [1, 2, 3].map((number_, i) => ({ step: number_, done: i < step, on: i === step }));
  const penalty = picked?.penalty || (step ? (step === 1 ? "−5" : "−10") : "");
  let go = null;
  if (picked) {
    const strike = picked.kind === "strike";
    const verb = !picked.direct ? L(A("Open")) : strike ? L(C("Strike")) : picked.skillLabel && picked.num ? `${picked.skillLabel} ${picked.num}` : L(C("Use"));
    const reason = picked.direct ? picked.blocked : "";
    const what = strike ? [picked.name, picked.roll, picked.penalty ? `(${F(A("Map"), { penalty: picked.penalty })})` : "", picked.damage.map(part => `${part.plus ? "+ " : ""}${part.formula} ${part.type}`.trim()).join(" ")].filter(Boolean).join(" ") : picked.effect;
    go = { verb, name: picked.name, id: picked.id, disabled: Boolean(reason), tip: reason || (picked.direct ? what || L(C("UseTip")) : L(A("OpenTip"))),
      icon: !picked.direct ? "fa-solid fa-up-right-from-square" : strike || picked.num ? "fa-solid fa-dice-d20" : "fa-solid fa-bolt" };
  }
  go = endTurnButton(hud, go) ?? go;
  const menu = [
    { id: "open", label: L(A("Menu.open")), icon: "fa-solid fa-sliders", disabled: !picked },
    { id: "damage", label: L(C("Menu.damage")), icon: "fa-solid fa-burst", disabled: picked?.kind !== "strike" },
    { id: "critical", label: L(C("Menu.critical")), icon: "fa-solid fa-burst", disabled: picked?.kind !== "strike" },
    { id: "endTurn", label: L(C("Menu.endTurn")), icon: "fa-solid fa-flag-checkered", disabled: !hud.turn?.canEnd }
  ];
  const footer = {
    actions: economy ? { pips: economy.actions.pips } : null,
    steps, map: penalty, inCombat: Boolean(economy),
    conditions: conditions.rows.map(row => ({ id: row.id, img: row.img, value: row.value > 0 ? row.value : "", tip: `${row.label}: ${firstSentence(row.text)}` })),
    go, suggestion: null, menu, menuOpen: Boolean(state.menuOpen), menuTip: menu.filter(entry => !entry.disabled).map(entry => entry.label).join(", ") || L(C("Menu.title")),
    blocks: Boolean(economy) || conditions.rows.length > 0
  };

  const showConditions = cat === "conditions" || (cat === "all" && layout !== "detail" && conditions.rows.length > 0);
  return {
    player: true, layout, cls: `av-${layout}`,
    header: { name: L(A("Title")), sub: F(A("Sub"), { name: actor.name, count: counts.all }) },
    searchLabel: F(A("Search"), { name: actor.name }), colLast: L(A("Uses")),
    cat, index, sections, columns: sections.some(entry => entry.rows.length > 0), query: state.query ?? "",
    conditions: showConditions ? conditions : null, intel: null, notes: null, stats: null, defenses: null, inventory: null,
    isAll: cat === "all", detail, footer, picked: picked?.id ?? "", rowsById: Object.fromEntries(all.map(row => [row.id, row])), decorate
  };
}

/** The cards layout: the cards of the other tabs in one scroll, a heading per kind, what can be used now first. */
export function allCardsContext(actor, state, hud) {
  const sections = ALL_CATS.map(cat => {
    const views = (hud.actions ?? []).filter(action => allCatOf(action) === cat).map(action => {
      try {
        return { ...cardView(actor, action, 0, hud.rawEconomy), pinned: hud.preferences?.pins?.includes?.(action.id) ?? false, search: action.name.toLowerCase() };
      } catch {
        return { id: action.id, name: action.name, icon: "fa-solid fa-circle-question", kind: "action", kindLabel: "ARCHUD.ActionHud.Kinds.action", hotkey: "", cost: { free: true, count: 0 }, detail: null, disabled: true, reason: L("ARCHUD.ActionHud.Cards.Unreadable") };
      }
    });
    return { key: cat, label: L(A(`Cat.${cat}`)), count: views.length, cards: [...views.filter(card => !card.disabled), ...views.filter(card => card.disabled)] };
  }).filter(section => section.count);
  return { sections, query: state.query ?? "", searchLabel: F(A("SearchShort"), { name: actor.name }), count: sections.reduce((sum, section) => sum + section.count, 0) };
}
