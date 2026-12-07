/**
 * HUD themes. A theme is one of: Sheet (PF2e's character sheet: crimson sidebars, parchment, blue tab strip), Dark (the original
 * Veilrunner HUD), My class (the sheet tinted with the character's class colours), one theme per PF2e class, or one of the
 * player's own. A theme sets seven parts (board Round 57, Dec 6): Main (--pf-red: sidebars and headers), Strip (--pf-blue: the tab
 * strip), Trim (--pf-gold: gold lines and labels), Panel (the middle: parchment or plain), Text (--ah-ink on the dark parts), and
 * the display and body fonts. The stylesheet works out every other shade from them.
 *
 * Picking (Rounds 57–59, Emily: "select from every available theme", "they need sorted better than mine - built in - classes",
 * "lets start with 1 have the rows be collapsable"): For you first (the theme in use, My class, your own, starred), then every theme
 * by its main colour's family; Sort can also give Name, Recent or Source. Search reads names and colour words.
 */
import { MODULE_ID, setting } from "./constants.mjs";

export const HUD_STYLES = Object.freeze(["sheet", "class", "custom", "dark"]);

/** [main, strip] for each PF2e class: the main colour tints sidebars and headers, the strip colour the tab bar. */
export const CLASS_COLORS = Object.freeze({
  alchemist: ["#2f5d23", "#4f3412"], animist: ["#4f5a2a", "#24364a"], barbarian: ["#7d1f0d", "#3b2a1a"], bard: ["#5e1a56", "#1f2a5e"],
  champion: ["#8a6a1e", "#1f2f5e"], cleric: ["#8c6d1f", "#33245e"], commander: ["#263a5c", "#5e1a1a"], druid: ["#2f5a2a", "#4a3a1a"],
  exemplar: ["#9a7a1e", "#26265e"], fighter: ["#6e1414", "#2a3440"], guardian: ["#4a5260", "#5e1a1a"], gunslinger: ["#6a4a1e", "#262626"],
  inventor: ["#7a3e12", "#1f3a4a"], investigator: ["#5a3e24", "#1f2a3a"], kineticist: ["#1d5c5c", "#7a3a12"], magus: ["#352570", "#5e1a1a"],
  monk: ["#a3561a", "#2a3a2a"], oracle: ["#3c2470", "#1f2a5e"], psychic: ["#6e2462", "#24245e"], ranger: ["#2a4f24", "#3a2a1a"],
  rogue: ["#2e333b", "#5e1a1a"], sorcerer: ["#5e1442", "#2a1f5e"], summoner: ["#1a536a", "#3a1f5e"], swashbuckler: ["#8c1a26", "#1f2a5e"],
  thaumaturge: ["#43345f", "#3a2a1a"], witch: ["#34253f", "#2a4a2a"], wizard: ["#1f3878", "#5e1a1a"]
});

/** PF2e's own look, for drawing Sheet and for filling the parts a theme leaves empty. */
export const SHEET_PARTS = Object.freeze({ main: "#5e0000", strip: "#171f69", trim: "#e9d7a1", text: "#f3e9d2", panel: "parchment", display: "", body: "" });
/** Dark (Dec 7: "the dark mode" had "noticable immediate issues"): the sheet's styles with charcoal sidebars and strip, muted gold
 *  trim and a dark middle panel, so every part of the HUD is drawn by the same rules as the other themes. */
const DARK_PARTS = Object.freeze({ main: "#2a2630", strip: "#1d1b22", trim: "#c9a24a", text: "#eee3d1", panel: "dark", display: "", body: "" });
export const PANELS = Object.freeze(["parchment", "plain", "dark"]);
export const FAMILIES = Object.freeze(["red", "brown", "gold", "green", "blue", "purple", "grey"]);
export const SORTS = Object.freeze(["colour", "name", "recent", "source"]);
/** Colour words search understands, per family. */
const FAMILY_WORDS = {
  red: ["red", "reds", "crimson", "maroon", "scarlet"], brown: ["brown", "browns", "orange", "bronze", "copper", "rust"],
  gold: ["gold", "golds", "yellow", "amber"], green: ["green", "greens", "olive", "forest"], blue: ["blue", "blues", "teal", "navy", "cyan"],
  purple: ["purple", "purples", "violet", "pink", "magenta", "plum"], grey: ["grey", "greys", "gray", "grays", "black", "dark", "silver", "steel"]
};

const HEX = /^#[0-9a-f]{6}$/i;
const hex = value => (HEX.test(String(value ?? "")) ? String(value).toLowerCase() : "");
const L = (key, fallback = key) => { const text = globalThis.game?.i18n?.localize?.(key); return text && text !== key ? text : fallback; };
const T = key => L(`ARCHUD.Settings.Theme.${key}`, key);

/** The actor's PF2e class slug, if it has one. */
export function classSlugOf(actor) {
  const item = actor?.class ?? actor?.itemTypes?.class?.[0] ?? null;
  return String(item?.slug ?? item?.system?.slug ?? "").toLowerCase() || null;
}
/** A class's name as PF2e writes it. */
export function className(slug) {
  const key = globalThis.CONFIG?.PF2E?.classTraits?.[slug];
  const name = key ? L(key, "") : "";
  return name || String(slug ?? "").replace(/^./, ch => ch.toUpperCase());
}

/** The two colours a style asks for, or null to keep PF2e's own. (The old three-style setting; still used for a character's class.) */
export function themeColors(style, actor, { primary = "", secondary = "" } = {}) {
  if (style === "class") {
    const colors = CLASS_COLORS[classSlugOf(actor)];
    return colors ? { primary: colors[0], secondary: colors[1] } : null;
  }
  if (style === "custom") {
    const main = hex(primary) || null;
    const strip = hex(secondary) || null;
    return main || strip ? { primary: main ?? "#5e0000", secondary: strip ?? "#171f69" } : null;
  }
  return null;
}

/* ---------- colour ---------- */

function hls(value) {
  const h = hex(value) || "#808080";
  const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return { h: 0, l, s: 0 };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  return { h: hue, l, s };
}
/** Which colour family a main colour falls in (by hue; nearly grey ones are Greys). */
export function family(value) {
  const { h, s } = hls(value);
  if (s < 0.15) return "grey";
  if (h >= 340 || h < 15) return "red";
  if (h < 40) return "brown";
  if (h < 60) return "gold";
  if (h < 160) return "green";
  if (h < 245) return "blue";
  return "purple";
}
const hueKey = value => (hls(value).h + 180) % 360;

/* ---------- the themes ---------- */

/** The player's own themes, cleaned up. */
export function mineList(raw = setting("customThemes", [])) {
  const list = Array.isArray(raw) ? raw : Object.values(raw ?? {});
  return list.filter(entry => entry?.id).map(entry => ({
    id: String(entry.id), name: String(entry.name || T("Untitled")).slice(0, 40),
    main: hex(entry.main) || SHEET_PARTS.main, strip: hex(entry.strip) || SHEET_PARTS.strip, trim: hex(entry.trim), text: hex(entry.text),
    panel: PANELS.includes(entry.panel) ? entry.panel : "parchment", display: String(entry.display ?? ""), body: String(entry.body ?? "")
  }));
}

/** One theme by its id: "sheet", "dark", "my-class", "class:<slug>" or "mine:<id>". */
export function themeById(id, { actor = null, mine = mineList() } = {}) {
  const key = String(id ?? "");
  if (key === "dark") return { id: "dark", name: T("Dark"), kind: "built", style: "sheet", tint: true, parts: { ...DARK_PARTS },
    own: { trim: DARK_PARTS.trim, text: DARK_PARTS.text, panel: "dark" } };
  if (key === "my-class") {
    const slug = classSlugOf(actor);
    const colors = CLASS_COLORS[slug];
    return { id: "my-class", name: T("MyClass"), sub: slug ? className(slug) : "", kind: "built", style: "sheet", tint: Boolean(colors),
      parts: colors ? { ...SHEET_PARTS, main: colors[0], strip: colors[1] } : { ...SHEET_PARTS } };
  }
  if (key.startsWith("class:")) {
    const slug = key.slice(6);
    const colors = CLASS_COLORS[slug];
    if (colors) return { id: key, name: className(slug), kind: "class", style: "sheet", tint: true, parts: { ...SHEET_PARTS, main: colors[0], strip: colors[1] } };
  }
  if (key.startsWith("mine:")) {
    const own = mine.find(entry => entry.id === key.slice(5));
    if (own) {
      const { id: _id, name, ...parts } = own;
      return { id: key, name, kind: "mine", style: "sheet", tint: true, own, parts: { ...SHEET_PARTS, ...Object.fromEntries(Object.entries(parts).filter(([, v]) => v)) } };
    }
  }
  return { id: "sheet", name: T("Sheet"), kind: "built", style: "sheet", tint: false, parts: { ...SHEET_PARTS } };
}

/** What applyTheme puts on the HUD for a theme: null keeps PF2e's own look. */
export function themeVars(theme) {
  if (!theme || !theme.tint) return null;
  const parts = theme.parts;
  const own = theme.own ?? {};
  return { primary: parts.main, secondary: parts.strip, trim: own.trim || "", text: own.text || "", panel: own.panel || "parchment", display: own.display || "", body: own.body || "" };
}

/** The theme in use. Before the first pick, the old "HUD style" setting decides (custom colours become one of your own). */
export function currentThemeId() {
  const id = String(setting("theme", "") ?? "");
  if (id) return id;
  const style = String(setting("hudStyle", "sheet"));
  if (style === "class") return "my-class";
  if (style === "dark") return "dark";
  if (style === "custom") return "mine:custom";
  return "sheet";
}

/** First use of the new setting: carry the old style over (custom colours as a theme of your own named "Custom"). */
export async function migrateTheme() {
  if (String(setting("theme", "") ?? "")) return false;
  const style = String(setting("hudStyle", "sheet"));
  if (style === "custom" && !mineList().some(entry => entry.id === "custom")) {
    const main = hex(setting("hudPrimary", "")) || SHEET_PARTS.main, strip = hex(setting("hudSecondary", "")) || SHEET_PARTS.strip;
    await game.settings.set(MODULE_ID, "customThemes", [...mineList(), { id: "custom", name: T("Custom"), main, strip, panel: "parchment" }]);
  }
  await game.settings.set(MODULE_ID, "theme", currentThemeId());
  return true;
}

/** Put a style on the HUD's root element: the two colours, and trim, text, panel and fonts when the theme sets them. */
export function applyTheme(root, style, colors) {
  if (!root) return;
  const tinted = Boolean(colors) && style !== "dark";
  root.classList.toggle("ah-sheet", style !== "dark");
  root.classList.toggle("ah-tinted", tinted);
  root.classList.toggle("ah-panel-plain", tinted && colors.panel === "plain");
  root.classList.toggle("ah-panel-dark", tinted && colors.panel === "dark");
  const set = (prop, value) => (value ? root.style?.setProperty?.(prop, value) : root.style?.removeProperty?.(prop));
  set("--pf-red", tinted ? colors.primary : "");
  set("--pf-blue", tinted ? colors.secondary : "");
  set("--pf-gold", tinted ? hex(colors.trim) : "");
  set("--pf-gold-edge", tinted && hex(colors.trim) ? `color-mix(in srgb, ${hex(colors.trim)} 86%, #6a4a10)` : "");
  set("--ah-ink", tinted ? hex(colors.text) : "");
  set("--pf-serif", tinted && colors.display ? fontStack(colors.display, "Eczar, Georgia, serif") : "");
  set("--pf-body-serif", tinted && colors.body ? fontStack(colors.body, "Gelasio, Georgia, serif") : "");
}
const fontStack = (font, fallback) => `"${String(font).replace(/["\\]/g, "")}", ${fallback}`;

/** The theme in use, on a HUD element, for this actor. */
export function applyCurrentTheme(root, actor) {
  const theme = themeById(currentThemeId(), { actor });
  applyTheme(root, theme.style, themeVars(theme));
  return theme;
}

/* ---------- the list, sorted and grouped ---------- */

/** Every theme there is, with what the cards show. */
export function allThemes({ actor = null, mine = mineList(), starred = setting("starredThemes", []) ?? [], current = currentThemeId() } = {}) {
  const stars = new Set(Array.isArray(starred) ? starred : []);
  const ids = ["sheet", "dark", "my-class", ...Object.keys(CLASS_COLORS).map(slug => `class:${slug}`), ...mine.map(entry => `mine:${entry.id}`)];
  return ids.map(id => {
    const theme = themeById(id, { actor, mine });
    const p = theme.parts;
    return { id, name: theme.name, sub: theme.sub ?? "", kind: theme.kind, mine: theme.kind === "mine", main: p.main, strip: p.strip, trim: p.trim, text: p.text,
      family: family(p.main), star: stars.has(id), on: id === current };
  });
}

/** For you: the theme in use, My class, your own, then the starred ones. */
export function forYou(entries) {
  const pick = [entries.find(e => e.on), entries.find(e => e.id === "my-class"), ...entries.filter(e => e.mine), ...entries.filter(e => e.star)];
  const seen = new Set();
  return pick.filter(e => e && !seen.has(e.id) && seen.add(e.id));
}

const byName = (a, b) => a.name.localeCompare(b.name);
/** Does a theme match what was typed: its name, or a colour word for its family. */
export function matches(entry, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  if (entry.name.toLowerCase().includes(q) || String(entry.sub ?? "").toLowerCase().includes(q)) return true;
  return (FAMILY_WORDS[entry.family] ?? []).some(word => word.startsWith(q) && q.length >= 3);
}

/**
 * The rows the Theme page shows: For you (unless searching), then by the sort: colour → a row per family (by hue within it),
 * name → one A–Z row, recent → Recent then the rest A–Z, source → Yours, Built in, Classes. Empty rows are left out.
 */
export function themeGroups(entries, { sort = "colour", query = "", recent = [] } = {}) {
  const found = entries.filter(entry => matches(entry, query));
  const groups = [];
  if (!String(query ?? "").trim()) groups.push({ id: "foryou", label: T("ForYou"), items: forYou(found) });
  if (sort === "name") groups.push({ id: "az", label: "A–Z", items: [...found].sort(byName) });
  else if (sort === "recent") {
    const order = (Array.isArray(recent) ? recent : []).filter(id => found.some(e => e.id === id));
    groups.push({ id: "recent", label: T("Recent"), items: order.map(id => found.find(e => e.id === id)) });
    groups.push({ id: "rest", label: "A–Z", items: found.filter(e => !order.includes(e.id)).sort(byName) });
  } else if (sort === "source") {
    groups.push({ id: "mine", label: T("Mine"), items: found.filter(e => e.mine) });
    groups.push({ id: "built", label: T("BuiltIn"), items: found.filter(e => e.kind === "built") });
    groups.push({ id: "classes", label: T("Classes"), items: found.filter(e => e.kind === "class").sort(byName) });
  } else {
    for (const fam of FAMILIES) groups.push({ id: fam, label: T(`Family.${fam}`), family: fam,
      items: found.filter(e => e.family === fam && e.id !== "my-class").sort((a, b) => hueKey(a.main) - hueKey(b.main) || byName(a, b)) });
  }
  return groups.filter(group => group.items.length || group.id === "foryou").map(group => ({ ...group, count: group.items.length }));
}

/** Which rows start open: For you and the family of the theme in use (colour sort); every row for the other sorts. */
export function rowOpen(group, { sort = "colour", rows = {}, current = null, query = "" } = {}) {
  if (String(query ?? "").trim()) return true;
  if (rows && typeof rows[group.id] === "boolean") return rows[group.id];
  if (sort !== "colour") return true;
  return group.id === "foryou" || group.family === current?.family;
}

/* ---------- sharing ---------- */

const CODE = "archud-theme:";
/** A theme as a code to paste elsewhere. */
export function exportCode(theme) {
  const p = theme.parts ?? {};
  const own = theme.own ?? {};
  const data = { name: theme.name, main: p.main, strip: p.strip, trim: own.trim || "", text: own.text || "", panel: own.panel || "parchment", display: own.display || "", body: own.body || "" };
  const json = JSON.stringify(data);
  const b64 = globalThis.btoa ? globalThis.btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, "utf8").toString("base64");
  return CODE + b64;
}
/** A pasted code back to a theme (without an id), or null. */
export function importCode(text) {
  const raw = String(text ?? "").trim();
  if (!raw.startsWith(CODE)) return null;
  try {
    const b64 = raw.slice(CODE.length);
    const json = globalThis.atob ? decodeURIComponent(escape(globalThis.atob(b64))) : Buffer.from(b64, "base64").toString("utf8");
    const data = JSON.parse(json);
    if (!hex(data.main) || !hex(data.strip)) return null;
    return mineList([{ ...data, id: "x" }])[0];
  } catch {
    return null;
  }
}
