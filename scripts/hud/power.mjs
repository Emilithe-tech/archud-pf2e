/**
 * ArcHUD's one button (design board Round 54; Emily, Dec 6: "the settings menu which would double as an activate and disable the
 * hud. I want it so if the players left click its enable/disable and right click to open the settings", then "#1 but in the 2nd
 * columnn" and "A - use the 2 swords instead of a custom icon also the A should be capitalised in ArcHUD").
 *
 * A toggle tool under the Tokens layer's tools in Foundry's scene controls, Foundry's fa-swords. Left-click turns ArcHUD on or off
 * for this player (client setting `enabled`): off means no combat HUD and no exploration bar. Right-click opens ArcHUD's settings
 * window (config.mjs). The quick menu that used to open beside the button is gone (Emily, Dec 7: "I also want to remove the
 * intermediary menu"); the window's sections are built from the rows here.
 */
import { DEFAULT_RECALL_ORDER, HEALTH_INDICATION_LABELS, MODULE_ID, REVEAL_MODES, REVEAL_MODE_LABELS, setting } from "./constants.mjs";
import { HEIGHT_PRESETS, SCALE_PRESETS, heightPct, heightPx, heightText, parseHeight, parseScale, scaleOf } from "./sizes.mjs";

export const TOOL = "archud";
const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const S = key => L(`ARCHUD.Settings.${key}`);
const format = (key, data) => globalThis.game?.i18n?.format?.(`ARCHUD.Settings.${key}`, data) ?? key;

export const isOn = () => setting("enabled", true) !== false;
export async function setOn(on) {
  await game.settings.set(MODULE_ID, "enabled", Boolean(on));
}

/** After the setting changes (here or on another of this player's windows): show or hide the HUD and the bar, light the tool. */
export async function applyPower(on = isOn()) {
  const arc = globalThis.game?.arcHud;
  if (on) { if (game.combat) await arc?.hud?.showForCombat?.({ force: true }); }
  else await arc?.hud?.close?.();
  arc?.syncExplore?.();
  const tool = globalThis.ui?.controls?.controls?.tokens?.tools?.[TOOL];
  if (tool) tool.active = on;
  const button = toolButton();
  if (button) decorate(button);
  arc?.refreshConfig?.();
}

/* ---------- the tool ---------- */

/** getSceneControlButtons: the tool, last under the Tokens tools. */
export function addTool(controls) {
  const tokens = controls?.tokens;
  if (!tokens?.tools) return false;
  tokens.tools[TOOL] = {
    name: TOOL, order: Object.keys(tokens.tools).length, title: "ArcHUD", icon: "fa-solid fa-swords",
    toggle: true, active: isOn(), visible: true,
    onChange: (event, active) => { if (Boolean(active) !== isOn()) setOn(active); }
  };
  return true;
}

function toolButton(root = globalThis.document) {
  return root?.querySelector?.(`button.tool[data-tool="${TOOL}"]`) ?? null;
}

const esc = text => String(text ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
/** The tooltip: ArcHUD · On, then what a click and a right-click do. */
export function tooltipHtml(on = isOn()) {
  return `<div class="archud-tip"><b>ArcHUD</b><span class="st ${on ? "on" : ""}">${esc(S(on ? "On" : "Off"))}</span>`
    + `<span class="k">${esc(S("Click"))}</span><em>${esc(S(on ? "TurnOff" : "TurnOn"))}</em>`
    + `<span class="k">${esc(S("RightClick"))}</span><em>${esc(S("Title"))}</em></div>`;
}
function decorate(button) {
  const on = isOn();
  button.dataset.tooltipHtml = tooltipHtml(on);
  button.setAttribute("aria-pressed", String(on));
  button.classList.add("archud-power");
}

/** renderSceneControls: the tooltip and the right-click on the tool's button. */
export function onRenderControls(app, element) {
  const root = element?.querySelector ? element : element?.[0] ?? app?.element;
  const button = toolButton(root);
  if (!button) return false;
  decorate(button);
  if (!button.dataset.archudMenu) {
    button.dataset.archudMenu = "1";
    button.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      globalThis.game?.arcHud?.openConfig?.();
    });
  }
  return true;
}

/* ---------- the settings' rows (the window's sections) ---------- */
const ALL_LAYOUTS = ["rows", "chips", "cards", "detail"];

const FACTS = ["weaknesses", "resistances", "immunities", "ac", "will", "reflex", "fortitude", "hp", "level"];

function row(key, kind, extra = {}) {
  return { key, kind, label: S(`Row.${key}`), tip: S(`Tip.${key}`), value: setting(key), ...extra };
}
const toggle = key => ({ ...row(key, "switch"), on: Boolean(setting(key)) });

/** A typed-or-picked size (Display page): what its box shows, and its list. */
function scaleRow(open) {
  const now = scaleOf(setting("actionHudScale", "auto"));
  const options = [{ value: "auto", label: S("FitScreen"), on: now.auto },
    ...SCALE_PRESETS.map(pct => ({ value: String(pct / 100), label: `${pct}%`, on: now.pct === pct }))];
  return row("actionHudScale", "combo", { text: now.auto ? S("Fit") : String(now.pct), unit: now.auto ? "" : "%", alt: "", options, open });
}
function heightRow(key, open, { windowHeight = globalThis.innerHeight || 1080, scale = 1 } = {}) {
  const stored = setting(key, "326");
  const height = parseHeight(stored) ?? { unit: "px", value: 326 };
  const px = heightPx(stored, { windowHeight, scale }), pct = heightPct(stored, { windowHeight, scale });
  // the list is in percent of the window, with the pixels beside each (Dec 9: "value in the drop down should main the percent")
  const options = HEIGHT_PRESETS.map(p => ({ value: `${p}%`, label: `${p}%`, px: `${heightPx(`${p}%`, { windowHeight, scale })} px`,
    on: height.unit === "%" ? height.value === p : false }));
  return row(key, "combo", height.unit === "%" ? { text: String(height.value), unit: "%", alt: `${px} px`, options, open }
    : { text: String(height.value), unit: "px", alt: `${pct}%`, options, open });
}

/**
 * Every section's rows, by id (the settings window shows one section at a time). Display (board Round 62, Dec 9: "the term needs
 * to be changed to Display and will be layout show and rolls") holds what Layout, Show and Rolls held, in three groups; each of its
 * rows says which group it starts (head).
 */
export function sectionRows({ gm = Boolean(globalThis.game?.user?.isGM), combo = null, windowHeight, scale } = {}) {
  const layout = String(setting("playerAllLayout", "rows"));
  const mode = String(setting("revealMode", "recall-knowledge"));
  const order = recallOrder(setting("recallOrder", DEFAULT_RECALL_ORDER));
  const hudScale = scale ?? (Number(globalThis.game?.arcHud?.hud?.state?.scale) || 1);
  const sizes = { windowHeight: windowHeight ?? (globalThis.innerHeight || 1080), scale: hudScale };
  const head = (id, icon) => ({ head: { label: S(`Sec.${id}`), icon } });
  const out = {
    display: [
      { ...scaleRow(combo === "actionHudScale"), ...head("layout", "fa-table-cells") },
      heightRow("panelMin", combo === "panelMin", sizes),
      heightRow("panelHeight", combo === "panelHeight", sizes),
      // All tab layout as pictures (Dec 9: "Rows - badges - Cards - two column")
      row("playerAllLayout", "pics", { options: ALL_LAYOUTS.map(value => ({ value, label: S(`Layout.${value}`), on: value === layout })) }),
      { ...toggle("autoShow"), ...head("show", "fa-eye") },
      toggle("exploreBar"),
      { ...toggle("flyTextHero"), ...head("rolls", "fa-dice-d20") },
      toggle("flyTextTarget"),
      toggle("autoRollStrikeDamage"), toggle("autoPlaceAbilityArea"), toggle("autoRollAbilityDamage")
    ]
  };
  // The Game Master's (board Round 62, Dec 9: "I think splitting it between automation and game settings would work better"): what
  // ArcHUD does by itself, and the table's rules and what players see, with the names Emily gave Game settings' rows. Rows a reveal
  // mode doesn't use: Recall Knowledge's two show only with it; a whisper for another mode is dimmed and says which it's for; Health
  // indication hides with Always shown (players see everything).
  if (gm) {
    const only = want => mode === want ? null : format("OnlyWith", { mode: REVEAL_MODE_LABELS[want] });
    const health = String(setting("healthIndication", "intel"));
    Object.assign(out, {
      auto: [
        { ...toggle("countOutsideRolls"), ...head("actions", "fa-diamond") }, toggle("trackMovement"), toggle("trackBundles"),
        { ...toggle("autoDying"), ...head("dying", "fa-heart-crack") },
        { ...toggle("announceReveals"), ...head("reveals", "fa-comment-dots"), off: only(REVEAL_MODES.RECALL) },
        { ...toggle("announceMechanicReveals"), off: only(REVEAL_MODES.MECHANIC) }
      ],
      game: [
        { ...toggle("enforceEconomy"), ...head("actions", "fa-diamond") },
        { ...row("revealMode", "select", { options: Object.entries(REVEAL_MODE_LABELS).map(([value, label]) => ({ value, label, on: value === mode })) }), ...head("intel", "fa-brain") },
        ...(mode === REVEAL_MODES.RECALL ? [
          // its own window (Dec 9: "The recall reveal order I would make that a button that pops up a new window", "it should just be
          // an elevated button nothing special")
          row("recallOrder", "button", { button: S("ChangeOrder"), action: "orderOpen" }),
          row("recallCriticalFacts", "number", { min: 1, max: 5, value: Number(setting("recallCriticalFacts", 2)) || 2 })
        ] : []),
        ...(mode === REVEAL_MODES.SHOWN ? [] : [row("healthIndication", "select", {
          options: Object.entries(HEALTH_INDICATION_LABELS).map(([value, label]) => ({ value, label: L(label), on: value === health }))
        })]),
        toggle("gmIntelOnClick")
      ]
    });
  }
  return out;
}

/** The Recall Knowledge order as facts, the ones left out after (as the setting reads them). */
export function recallOrder(text) {
  const named = String(text ?? "").split(",").map(part => part.trim().toLowerCase()).filter(part => FACTS.includes(part));
  return [...new Set([...named, ...FACTS])];
}

export function bindingText() {
  const bindings = globalThis.game?.keybindings?.get?.(MODULE_ID, "toggleHud") ?? [];
  const first = bindings[0];
  if (!first?.key) return { set: false, text: S("NotSet") };
  const key = String(first.key).replace(/^Key/, "").replace(/^Digit/, "");
  return { set: true, text: [...(first.modifiers ?? []), key].join(" + ") };
}

/* ---------- the rows' handlers (the settings window uses them) ---------- */

/** A click on a row's control: saves it and says whether it was one (then the caller re-renders). */
export async function rowClick(target) {
  if (!target || target.matches?.("input, select")) return false;
  if (target.dataset.power !== undefined) { await setOn(!isOn()); return true; }
  const key = target.dataset.set;
  if (!key) return false;
  if (target.dataset.step) {
    const row = target.closest("[data-row]");
    const value = Math.max(Number(row.dataset.min), Math.min(Number(row.dataset.max), Number(setting(key)) + Number(target.dataset.step)));
    await game.settings.set(MODULE_ID, key, value);
  } else if (target.getAttribute("role") === "switch") await game.settings.set(MODULE_ID, key, !setting(key));
  else await game.settings.set(MODULE_ID, key, target.dataset.value);
  return true;
}
export const ROW_CLICK = "[data-set], [data-power], [data-step]";

/** A range moving: its number follows. */
export function rowInput(event) {
  const range = event.target.closest?.("input[type=range][data-set]");
  if (range) range.closest("[data-row]")?.querySelector("em")?.replaceChildren(String(range.value));
}

/** A select, range or colour field set: saved. A size typed into its box (Display page) is read first: HUD size as a percent or Fit,
 *  a composer height as px or % (a bare number keeps the box's unit); what can't be read puts the box back. */
/** The field a change event saves through rowChange: a size box itself (it has no [data-set] above it), else its row's field. */
export function changedField(field) {
  return field?.matches?.("[data-combo]") ? field : field?.closest?.("[data-set]") ?? null;
}

export async function rowChange(field) {
  if (field?.dataset?.combo) {
    const key = field.dataset.combo;
    const raw = String(field.value ?? "").trim();
    if (key === "actionHudScale") {
      const value = parseScale(raw);
      if (value !== null) await game.settings.set(MODULE_ID, key, String(value));
    } else {
      const value = parseHeight(/[a-z%]$/i.test(raw) ? raw : `${raw}${field.dataset.unit === "%" ? "%" : ""}`);
      if (value) await game.settings.set(MODULE_ID, key, heightText(value));
    }
    return true;
  }
  if (!field?.dataset?.set || !("value" in field)) return false;
  await game.settings.set(MODULE_ID, field.dataset.set, field.type === "range" ? Number(field.value) : field.value);
  return true;
}

let dragged = "";
export function rowDragStart(event) {
  dragged = event.target.closest?.("[data-fact]")?.dataset.fact ?? "";
  event.dataTransfer?.setData?.("text/plain", dragged);
}
/** A Recall Knowledge fact dropped on another: the order saved. */
export async function rowDrop(event) {
  const onto = event.target.closest?.("[data-fact]")?.dataset.fact;
  if (!onto || !dragged || onto === dragged) return false;
  event.preventDefault();
  const order = recallOrder(setting("recallOrder", DEFAULT_RECALL_ORDER)).filter(fact => fact !== dragged);
  order.splice(order.indexOf(onto), 0, dragged);
  dragged = "";
  await game.settings.set(MODULE_ID, "recallOrder", order.join(", "));
  return true;
}

export function registerPower() {
  Hooks.on("getSceneControlButtons", addTool);
  Hooks.on("renderSceneControls", onRenderControls);
}
