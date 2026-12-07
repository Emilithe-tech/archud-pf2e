/**
 * ArcHUD's settings window (board Rounds 55–59; Emily, Dec 6: "So I want to design the actual settings window", "iterate on 1.",
 * "instead of display it should be Theme", "lets start with 1  have the rows be collapsable", "yea looks good implement").
 *
 * Sections down the left: This computer (Theme, Layout, Show, Rolls, Keys), the GM's own (Intel on click) and the table's (Economy,
 * Dying, Intel). Every section but Theme is the rows of the menu beside the swords button. Theme (Round 59 · A1 with C7–C9 and
 * B4–B6): a preview, then every theme as small cards in rows that fold: For you, then by colour family. Hovering a card previews
 * it, a click puts it on, ⋯ gives Use · Star · Duplicate · Export, Edit opens your own in the editor. Search reads names and
 * colour words. Right-click the swords to open it (Dec 7: the quick menu that sat in between is gone).
 */
import { MODULE_ID, setting } from "./constants.mjs";
import { ROW_CLICK, bindingText, isOn, rowChange, rowClick, rowDragStart, rowDrop, rowInput, sectionRows, setOn } from "./power.mjs";
import {
  CLASS_COLORS, PANELS, SHEET_PARTS, SORTS, allThemes, className, currentThemeId, exportCode, importCode, mineList, rowOpen, themeById, themeGroups
} from "./themes.mjs";

export const WINDOW_TEMPLATE = `modules/${MODULE_ID}/templates/settings/window.hbs`;
export const WINDOW_PARTIALS = ["row", "theme"].map(name => `modules/${MODULE_ID}/templates/settings/${name}.hbs`);
const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const S = key => L(`ARCHUD.Settings.${key}`);
const T = key => L(`ARCHUD.Settings.Theme.${key}`);
const ICONS = { theme: "fa-palette", layout: "fa-table-cells", show: "fa-eye", rolls: "fa-dice-d20", keys: "fa-keyboard", gmhere: "fa-crosshairs", economy: "fa-diamond", dying: "fa-heart-crack", intel: "fa-brain" };
const TITLES = { theme: "Nav.theme", layout: "Nav.layout", show: "Show", rolls: "Rolls", keys: "Keys", gmhere: "Nav.gmhere", economy: "Economy", dying: "Dying", intel: "Intel" };
const HEX = /^#[0-9a-f]{6}$/i;
const PART_KEYS = ["main", "strip", "trim", "text"];

/** The character the HUD is about, for My class. */
function heroActor() {
  const game = globalThis.game;
  return game?.arcHud?.hud?.actor ?? game?.user?.character ?? globalThis.canvas?.tokens?.controlled?.[0]?.actor ?? null;
}
const fontStack = (font, fallback) => (font ? `"${String(font).replace(/["\\]/g, "")}", ${fallback}` : fallback);

/** A theme's parts as CSS variables for the preview and the cards. */
export function previewOf(theme) {
  const p = theme.parts;
  const own = theme.own ?? {};
  const style = [`--tp-main: ${p.main}`, `--tp-strip: ${p.strip}`, `--tp-trim: ${own.trim || p.trim}`, `--tp-text: ${own.text || p.text}`,
    `--tp-display: ${fontStack(own.display, "Eczar, Georgia, serif")}`, `--tp-body: ${fontStack(own.body, "Gelasio, Georgia, serif")}`].join("; ");
  const panel = own.panel || p.panel;
  return { name: theme.name, style, dark: panel === "dark", plain: panel === "plain" };
}

/** Fonts Foundry knows, PF2e's first. */
export function fontChoices() {
  let names = [];
  try { names = Object.keys(globalThis.foundry?.applications?.settings?.menus?.FontConfig?.getAvailableFontChoices?.() ?? {}); } catch { names = []; }
  if (!names.length) names = Object.keys(globalThis.CONFIG?.fontDefinitions ?? {});
  const pf2e = ["Eczar", "Gelasio", "Roboto", "Roboto Condensed"];
  return [...pf2e, ...[...new Set(names)].filter(name => !pf2e.includes(name)).sort((a, b) => a.localeCompare(b))];
}

/** The editor for one of your own themes. */
export function editorContext(state, mine = mineList()) {
  const own = mine.find(entry => entry.id === state.editing);
  if (!own) return null;
  const theme = themeById(`mine:${own.id}`, { mine });
  const fonts = fontChoices();
  const part = PART_KEYS.includes(state.part) ? state.part : "main";
  return {
    id: own.id, themeId: theme.id, name: own.name,
    colours: PART_KEYS.map(key => ({ key, label: T(`Part.${key}`), tip: T(`PartTip.${key}`), value: own[key] || SHEET_PARTS[key], set: Boolean(own[key]), optional: key === "trim" || key === "text", on: key === part })),
    panels: PANELS.map(value => ({ value, label: T(`Panel.${value}`), on: own.panel === value })),
    fonts: ["display", "body"].map(key => {
      const list = own[key] && !fonts.includes(own[key]) ? [...fonts, own[key]] : fonts;
      return { key, label: T(`Part.${key}`), tip: T(`PartTip.${key}`), options: [{ value: "", label: `${T("Default")} (${key === "display" ? "Eczar" : "Gelasio"})`, on: !own[key] }, ...list.map(value => ({ value, label: value, on: own[key] === value }))] };
    }),
    part, partLabel: T(`Part.${part}`),
    classes: Object.entries(CLASS_COLORS).map(([slug, [main]]) => ({ name: className(slug), value: main }))
  };
}

/** The Theme page: the preview, the tools, the rows of cards (or the editor). */
export function themePage(state = {}, actor = heroActor()) {
  const mine = mineList();
  const current = currentThemeId();
  const entries = allThemes({ actor, mine, current });
  const cur = entries.find(entry => entry.on) ?? entries[0];
  const sort = SORTS.includes(setting("themeSort", "colour")) ? setting("themeSort", "colour") : "colour";
  const rows = setting("themeRows", {}) ?? {};
  const query = String(state.query ?? "");
  const previews = new Map();
  const groups = themeGroups(entries, { sort, query, recent: setting("recentThemes", []) ?? [] }).map(group => ({
    ...group, open: rowOpen(group, { sort, rows, current: cur, query }), foryou: group.id === "foryou",
    items: group.items.map(entry => {
      const pv = previews.get(entry.id) ?? previews.set(entry.id, previewOf(themeById(entry.id, { actor, mine }))).get(entry.id);
      return { ...entry, preview: pv.style, dark: pv.dark, menu: state.menuFor === `${group.id}:${entry.id}`, group: group.id };
    })
  }));
  const editor = state.editing ? editorContext(state, mine) : null;
  const shown = editor ? themeById(editor.themeId, { actor, mine }) : themeById(current, { actor, mine });
  return {
    query, searching: Boolean(query.trim()), found: new Set(groups.flatMap(group => group.items.map(item => item.id))).size,
    sort, sorts: SORTS.map(value => ({ value, label: T(`Sort.${value}`), on: value === sort })),
    allOpen: groups.every(group => group.open), groups, preview: previewOf(shown), editor
  };
}

/** The keybindings, for Keys. */
function keyRows() {
  const actions = globalThis.game?.keybindings?.actions;
  const list = actions ? [...actions.entries()].filter(([id]) => id.startsWith(`${MODULE_ID}.`)) : [];
  if (!list.length) return [{ label: S("Row.toggleHud"), text: bindingText().text, set: bindingText().set }];
  return list.map(([id, action]) => {
    const bound = globalThis.game.keybindings.get(MODULE_ID, id.slice(MODULE_ID.length + 1)) ?? [];
    const text = bound.map(b => [...(b.modifiers ?? []), String(b.key ?? "").replace(/^Key/, "").replace(/^Digit/, "")].join(" + ")).filter(Boolean).join(", ");
    return { label: L(action.name ?? id), text: text || S("NotSet"), set: Boolean(text) };
  });
}

/** Everything the window shows. */
export function configContext(state = {}, { gm = Boolean(globalThis.game?.user?.isGM), actor = heroActor() } = {}) {
  const rows = sectionRows({ gm });
  const groups = [
    { label: S("ThisComputer"), items: ["theme", "layout", "show", "rolls", "keys"] },
    ...(gm ? [{ label: S("GmHere"), gm: true, items: ["gmhere"] }, { label: S("Table"), gm: true, items: ["economy", "dying", "intel"] }] : [])
  ];
  const ids = groups.flatMap(group => group.items);
  const section = ids.includes(state.section) ? state.section : "theme";
  const nav = groups.map(group => ({ ...group, items: group.items.map(id => ({ id, label: S(TITLES[id]), icon: ICONS[id], on: id === section })) }));
  const page = {
    id: section, title: S(TITLES[section]), gm: groups.find(group => group.items.includes(section))?.gm ?? false,
    rows: rows[section] ?? null, keys: section === "keys" ? keyRows() : null,
    theme: section === "theme" ? themePage(state, actor) : null, canReset: section !== "keys"
  };
  return { on: isOn(), gm, nav, page };
}

/* ---------- saving ---------- */

async function save(key, value) { await game.settings.set(MODULE_ID, key, value); }
export async function useTheme(id) {
  const recent = (setting("recentThemes", []) ?? []).filter(entry => entry !== id);
  await save("recentThemes", [id, ...recent].slice(0, 8));
  await save("theme", id);
}
export async function toggleStar(id) {
  const stars = new Set(setting("starredThemes", []) ?? []);
  if (stars.has(id)) stars.delete(id); else stars.add(id);
  await save("starredThemes", [...stars]);
}
const newId = () => globalThis.foundry?.utils?.randomID?.(12) ?? Math.random().toString(36).slice(2, 14);
/** A copy of any theme as one of your own; returns its id. */
export async function duplicateTheme(id, { name = null } = {}) {
  const mine = mineList();
  const theme = themeById(id, { actor: heroActor(), mine });
  const own = theme.own ?? {};
  const copy = { id: newId(), name: (name ?? `${theme.name} ${T("Copy")}`).slice(0, 40), main: theme.parts.main, strip: theme.parts.strip,
    trim: own.trim || "", text: own.text || "", panel: own.panel || "parchment", display: own.display || "", body: own.body || "" };
  await save("customThemes", [...mine, copy]);
  return copy.id;
}
export async function updateMine(id, patch) {
  const mine = mineList().map(entry => (entry.id === id ? { ...entry, ...patch } : entry));
  await save("customThemes", mine);
}
export async function deleteMine(id) {
  await save("customThemes", mineList().filter(entry => entry.id !== id));
  await save("starredThemes", (setting("starredThemes", []) ?? []).filter(entry => entry !== `mine:${id}`));
  if (currentThemeId() === `mine:${id}`) await save("theme", "sheet");
}
/** The settings a section's Reset puts back. */
export async function resetSection(section) {
  if (section === "theme") {
    await save("themeRows", {});
    await save("themeSort", "colour");
    return save("theme", "sheet");
  }
  const rows = sectionRows({ gm: Boolean(globalThis.game?.user?.isGM) })[section] ?? [];
  for (const row of rows) {
    const config = globalThis.game?.settings?.settings?.get?.(`${MODULE_ID}.${row.key}`);
    if (config && "default" in config) await save(row.key, config.default);
  }
}

/* ---------- the window ---------- */

let WindowClass = null;
let instance = null;

/** The window's class, made the first time it's needed (Foundry's application classes exist by then). */
export function configClass() {
  if (WindowClass) return WindowClass;
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  const act = fn => async function (event, target) { await fn.call(this, event, target); };
  WindowClass = class ArcConfig extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "archud-config", tag: "section", classes: ["archud-config"],
      window: { title: "ArcHUD", icon: "fa-solid fa-swords", resizable: true },
      position: { width: 1000, height: 700 },
      actions: {
        section: act(function (event, target) { Object.assign(this.state, { section: target.dataset.section, editing: null, menuFor: null, query: "" }); return this.render(); }),
        closeConfig: act(function () { return this.close(); }),
        resetSection: act(async function () {
          const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: S("ResetTitle") }, content: `<p>${S("ResetAsk")}</p>` });
          if (!ok) return;
          await resetSection(this.state.section);
          this.state.editing = null;
          return this.render();
        }),
        themeUse: act(async function (event, target) { this.state.menuFor = null; await useTheme(target.closest("[data-theme]").dataset.theme); return this.render(); }),
        themeStar: act(async function (event, target) { this.state.menuFor = null; await toggleStar(target.closest("[data-theme]").dataset.theme); return this.render(); }),
        themeMenu: act(function (event, target) {
          const key = `${target.dataset.group}:${target.closest("[data-theme]").dataset.theme}`;
          this.state.menuFor = this.state.menuFor === key ? null : key;
          return this.render();
        }),
        themeDup: act(async function (event, target) {
          const id = await duplicateTheme(target.closest("[data-theme]").dataset.theme);
          Object.assign(this.state, { editing: id, menuFor: null, part: "main" });
          return this.render();
        }),
        themeNew: act(async function () {
          const id = await duplicateTheme(currentThemeId(), { name: T("NewTheme") });
          Object.assign(this.state, { editing: id, menuFor: null, part: "main" });
          return this.render();
        }),
        themeEdit: act(function (event, target) {
          Object.assign(this.state, { editing: target.closest("[data-theme]").dataset.theme.replace(/^mine:/, ""), menuFor: null, part: "main" });
          return this.render();
        }),
        themeBack: act(function () { this.state.editing = null; return this.render(); }),
        themeDelete: act(async function (event, target) {
          const id = target.closest("[data-theme]").dataset.theme.replace(/^mine:/, "");
          const own = mineList().find(entry => entry.id === id);
          if (!own) return;
          const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: T("DeleteTitle") }, content: `<p>${foundry.utils.escapeHTML?.(own.name) ?? own.name}</p>` });
          if (!ok) return;
          await deleteMine(id);
          Object.assign(this.state, { editing: null, menuFor: null });
          return this.render();
        }),
        themeExport: act(async function (event, target) {
          const id = target.closest("[data-theme]").dataset.theme;
          const code = exportCode(themeById(id, { actor: heroActor() }));
          this.state.menuFor = null;
          try { await (game.clipboard?.copyPlainText?.(code) ?? navigator.clipboard.writeText(code)); ui.notifications?.info?.(T("Copied")); }
          catch { await foundry.applications.api.DialogV2.prompt({ window: { title: T("Export") }, content: `<textarea readonly rows="4" style="width:100%">${code}</textarea>` }); }
          return this.render();
        }),
        themeImport: act(async function () {
          const text = await foundry.applications.api.DialogV2.prompt({
            window: { title: T("Import") }, content: `<textarea name="code" rows="4" style="width:100%" placeholder="archud-theme:…"></textarea>`,
            ok: { label: T("Import"), callback: (event, button) => button.form.elements.code.value }
          }).catch(() => null);
          if (!text) return;
          const theme = importCode(text);
          if (!theme) return ui.notifications?.warn?.(T("BadCode"));
          const { id: _x, ...parts } = theme;
          const id = newId();
          await save("customThemes", [...mineList(), { ...parts, id }]);
          Object.assign(this.state, { editing: id, part: "main" });
          return this.render();
        }),
        themeRow: act(async function (event, target) {
          const page = themePage(this.state);
          const group = page.groups.find(entry => entry.id === target.dataset.group);
          await save("themeRows", { ...(setting("themeRows", {}) ?? {}), [target.dataset.group]: !group?.open });
          return this.render();
        }),
        themeRowsAll: act(async function (event, target) {
          const open = target.dataset.open === "1";
          const page = themePage(this.state);
          await save("themeRows", { ...(setting("themeRows", {}) ?? {}), ...Object.fromEntries(page.groups.map(group => [group.id, open])) });
          return this.render();
        }),
        themeSwatch: act(async function (event, target) {
          await updateMine(this.state.editing, { [this.state.part || "main"]: target.dataset.value });
          return this.render();
        }),
        themePanel: act(async function (event, target) { await updateMine(this.state.editing, { panel: target.dataset.value }); return this.render(); }),
        themePartClear: act(async function (event, target) { await updateMine(this.state.editing, { [target.dataset.part]: "" }); return this.render(); })
      }
    };
    static PARTS = { main: { template: WINDOW_TEMPLATE, scrollable: [".acf-page"] } };
    state = { section: "theme", editing: null, query: "", menuFor: null, part: "main" };
    #typing = null;

    async _prepareContext() { return configContext(this.state); }

    _onRender(context, options) {
      super._onRender(context, options);
      if (this.state.focusSearch) {
        const input = this.element.querySelector("[data-theme-search]");
        if (input) { input.focus(); input.setSelectionRange?.(input.value.length, input.value.length); }
        this.state.focusSearch = false;
      }
    }

    _onFirstRender(context, options) {
      super._onFirstRender?.(context, options);
      const root = this.element;
      root.addEventListener("click", async event => {
        if (this.state.menuFor && !event.target.closest("[data-card-menu], [data-action=themeMenu]")) { this.state.menuFor = null; this.render(); }
        if (event.target.closest("[data-action]")) return;
        const done = await rowClick(event.target.closest(ROW_CLICK));
        if (done) this.render();
      });
      root.addEventListener("input", event => {
        rowInput(event);
        const search = event.target.closest("[data-theme-search]");
        if (search) {
          clearTimeout(this.#typing);
          this.#typing = setTimeout(() => { Object.assign(this.state, { query: search.value, focusSearch: true, menuFor: null }); this.render(); }, 160);
          return;
        }
        const colour = event.target.closest("input[type=color][data-part]");
        if (colour) {
          root.querySelector("[data-theme-preview]")?.style.setProperty(`--tp-${colour.dataset.part}`, colour.value);
          const hex = colour.closest("[data-part-row]")?.querySelector("[data-part-hex]");
          if (hex) hex.value = colour.value;
        }
      });
      root.addEventListener("change", async event => {
        const field = event.target;
        if (field.matches("[data-theme-sort]")) { await save("themeSort", field.value); return this.render(); }
        if (field.matches("[data-theme-name]")) { await updateMine(this.state.editing, { name: field.value.trim().slice(0, 40) || T("Untitled") }); return this.render(); }
        if (field.matches("input[type=color][data-part]")) { await updateMine(this.state.editing, { [field.dataset.part]: field.value }); return this.render(); }
        if (field.matches("[data-part-hex]")) {
          const value = field.value.trim().startsWith("#") ? field.value.trim() : `#${field.value.trim()}`;
          if (HEX.test(value)) await updateMine(this.state.editing, { [field.dataset.partHex]: value.toLowerCase() });
          return this.render();
        }
        if (field.matches("[data-font]")) { await updateMine(this.state.editing, { [field.dataset.font]: field.value }); return this.render(); }
        if (await rowChange(field.closest("[data-set]"))) this.render();
      });
      root.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        if (this.state.menuFor) { event.stopPropagation(); this.state.menuFor = null; this.render(); }
        else if (event.target.closest("[data-theme-search]") && this.state.query) { event.stopPropagation(); Object.assign(this.state, { query: "", focusSearch: true }); this.render(); }
      });
      // hovering a card previews it; leaving the cards puts the preview back
      root.addEventListener("pointerover", event => {
        const card = event.target.closest("[data-theme-card]");
        const preview = root.querySelector("[data-theme-preview]");
        if (!card || !preview) return;
        preview.dataset.back ??= preview.getAttribute("style") ?? "";
        preview.dataset.backName ??= preview.querySelector("[data-preview-name]")?.textContent ?? "";
        preview.dataset.wasDark ??= preview.classList.contains("dark") ? "1" : "0";
        preview.setAttribute("style", card.dataset.preview);
        preview.classList.toggle("dark", card.dataset.dark === "1");
        preview.classList.add("hover");
        const name = preview.querySelector("[data-preview-name]");
        if (name) name.textContent = card.dataset.name;
      });
      root.addEventListener("pointerout", event => {
        const from = event.target.closest?.("[data-theme-groups]");
        if (!from || from.contains(event.relatedTarget)) return;
        const preview = root.querySelector("[data-theme-preview]");
        if (!preview || preview.dataset.back === undefined) return;
        preview.setAttribute("style", preview.dataset.back);
        preview.classList.toggle("dark", preview.dataset.wasDark === "1");
        preview.classList.remove("hover");
        const name = preview.querySelector("[data-preview-name]");
        if (name) name.textContent = preview.dataset.backName;
        delete preview.dataset.back;
        delete preview.dataset.backName;
        delete preview.dataset.wasDark;
      });
      root.addEventListener("pointerdown", event => {
        const part = event.target.closest("[data-part-row]");
        if (!part) return;
        this.state.part = part.dataset.partRow;
        root.querySelectorAll("[data-part-row]").forEach(row => row.classList.toggle("on", row === part));
        const label = root.querySelector("[data-part-label]");
        if (label) label.textContent = part.querySelector(".nm")?.textContent ?? "";
      });
      root.addEventListener("dragstart", rowDragStart);
      root.addEventListener("dragover", event => { if (event.target.closest?.("[data-fact]")) event.preventDefault(); });
      root.addEventListener("drop", async event => { if (await rowDrop(event)) this.render(); });
    }
  };
  return WindowClass;
}

/** Open the window (on a section), or bring it forward. */
export function openConfig(section = null) {
  const Window = configClass();
  instance ??= new Window();
  if (section) Object.assign(instance.state, { section, editing: null, menuFor: null, query: "" });
  instance.render({ force: true });
  instance.bringToFront?.();
  return instance;
}

/** Re-draw the window if it's open (the On switch after a left-click on the swords). */
export function refreshConfig() {
  if (instance?.rendered) instance.render();
}
export function closeConfig() {
  return instance?.rendered ? instance.close() : null;
}

/** Foundry's Configure Settings gets a button for the window. */
export function registerConfigMenu() {
  const Window = configClass();
  class OpenArcConfig extends Window {
    render() { openConfig(); return this; }
  }
  game.settings.registerMenu(MODULE_ID, "config", {
    name: "ArcHUD", label: S("Open"), icon: "fa-solid fa-swords", type: OpenArcConfig, restricted: false
  });
}

export { isOn, setOn };
