/**
 * Out of combat: the exploration bar (design board Rounds 45–52, Dec 4).
 *
 * Emily: "creating a minimize version that does runs when combat is not active?" → Round 47 ("It should be the full card in
 * the location of 3 - something Argon does well is access to the sub menu/sheets the player needs. like the party sheet -
 * treat wounds - and rest for the night", then "jsut the portrait image not the health bar") → Round 48 · 8 (the buttons in
 * the name plate) → Round 50 ("I am trying to do it so they can do most of their rolls while in the minimized mode") →
 * Round 51 · 2 ("I like 2 more"; "It shouldnt be in combat - out of combat is fine") → Round 52 · 1 ("version 1 is good jsut
 * make it look like the health bar from the hud with the non round edges").
 *
 * A small bar at the screen's bottom left while no combat is running: the character's portrait (name, class, Hero Points,
 * conditions, HP, and Sheet · Party · Treat Wounds · Rest in its plate), then Checks, Skills and Downtime, each a menu of
 * rolls, and the exploration activity, whose menu also holds the exploration checks. Foundry's hotbar stays.
 * Rolls go through PF2e as from the sheet.
 */
import { MODULE_ID, number, setting } from "./constants.mjs";
import { combatantForActor } from "./economy.mjs";
import { composerEvent } from "./execution.mjs";
import { conditionLine, memberConditions } from "./party.mjs";
import { actorLevel, heroPoints, hitPoints, partyFor, partyMembers, pf2eAction, pf2eActions } from "./pf2e.mjs";
import { trimPortraits } from "./portraits.mjs";
import { applyCurrentTheme } from "./themes.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const E = key => `ARCHUD.Explore.${key}`;
const signed = value => (number(value) >= 0 ? `+${number(value)}` : `−${Math.abs(number(value))}`);
const RANKS = ["Untrained", "Trained", "Expert", "Master", "Legendary"];
const rankLabel = rank => L(E(`Rank.${RANKS[Math.max(0, Math.min(4, number(rank)))]}`));

export const TEMPLATE = `modules/${MODULE_ID}/templates/explore/bar.hbs`;
export const MENUS = ["checks", "skills", "downtime", "explore"];

/** PF2e's exploration activities (Player Core): an icon and a line each. Others read their own first sentence. */
export const ACTIVITY_LOOK = Object.freeze({
  "avoid-notice": { icon: "fa-user-secret", line: "AvoidNotice", initiative: "stealth" },
  defend: { icon: "fa-shield-halved", line: "Defend" },
  "detect-magic": { icon: "fa-wand-sparkles", line: "DetectMagic" },
  "follow-the-expert": { icon: "fa-people-arrows", line: "FollowTheExpert" },
  hustle: { icon: "fa-person-running", line: "Hustle" },
  investigate: { icon: "fa-magnifying-glass", line: "Investigate" },
  "repeat-a-spell": { icon: "fa-repeat", line: "RepeatASpell" },
  scout: { icon: "fa-binoculars", line: "Scout", note: "AlliesPlusOne" },
  search: { icon: "fa-eye", line: "Search" }
});

/**
 * The nine Player Core activities in PF2e's Actions compendium (pf2e.actionspf2e). Dec 4, 20:41 (Emily's screenshot: the
 * activity list read "None on the sheet"): a sheet without them still lists them; picking one adds it to the sheet first,
 * as dragging it from the compendium would, then makes it the activity.
 */
export const STANDARD_ACTIVITIES = Object.freeze({
  "avoid-notice": "IE2nThCmoyhQA0Jn", defend: "cYtYKa1gDEl7y2N0", "detect-magic": "Yb0C1uLzeHrVLl7a", "follow-the-expert": "tfa4Sh7wcxCEqL29",
  hustle: "JuqmIAnkL9hVGai8", investigate: "EwgTZBWsc8qKaViP", "repeat-a-spell": "OQaFzDtVEOMWizJJ", scout: "kV3XM0YJeS2KCSOb", search: "TiNDYUGlMmxzxBYU"
});
const compendiumUuid = id => `Compendium.pf2e.actionspf2e.Item.${id}`;

/** Exploration checks PF2e has as actions: the skill each rolls, and the rank it needs. */
export const EXPLORE_CHECKS = Object.freeze([
  { slug: "sense-direction", icon: "fa-compass", stat: "survival" },
  { slug: "track", icon: "fa-shoe-prints", stat: "survival", rank: 1 },
  { slug: "gather-information", icon: "fa-comments", stat: "diplomacy" },
  { slug: "make-an-impression", icon: "fa-handshake", stat: "diplomacy" },
  { slug: "coerce", icon: "fa-hand-fist", stat: "intimidation" },
  { slug: "impersonate", icon: "fa-masks-theater", stat: "deception" },
  { slug: "repair", icon: "fa-screwdriver-wrench", stat: "crafting" },
  { slug: "squeeze", icon: "fa-person-falling", stat: "acrobatics", rank: 1 },
  { slug: "identify-alchemy", icon: "fa-flask", stat: "crafting", rank: 1 }
]);

/** Downtime: Earn Income and Craft are PF2e's own dialogs; the rest are actions with one skill. */
export const DOWNTIME = Object.freeze([
  { id: "earn-income", icon: "fa-coins", macro: "earnIncome" },
  { id: "craft", icon: "fa-hammer", macro: "craft", stat: "crafting" },
  { slug: "subsist", icon: "fa-wheat-awn", stat: ["survival", "society"] },
  { slug: "treat-disease", icon: "fa-virus", stat: "medicine", rank: 1 },
  { slug: "create-forgery", icon: "fa-signature", stat: "society", rank: 1 }
]);

const skillOf = (actor, slug) => actor?.skills?.[slug] ?? null;
const rankOf = statistic => number(statistic?.rank);
// PF2e's actions name themselves with a localization key ("PF2E.Actions.SenseDirection.Title")
const actionName = (slug, fallback) => { const name = pf2eAction(slug)?.name; return name ? L(name) : fallback; };
const bestStat = (actor, stats) => [].concat(stats).map(slug => skillOf(actor, slug)).filter(Boolean).sort((a, b) => number(b.mod) - number(a.mod))[0] ?? null;

/** Whose bar it is: the token you control if it's yours, else your assigned character; a GM sees the token they select. */
export function exploreActor(user = globalThis.game?.user, controlled = globalThis.canvas?.tokens?.controlled ?? []) {
  const token = [...controlled].reverse().find(entry => entry?.actor && (user?.isGM || entry.actor.isOwner));
  const actor = token?.actor ?? (user?.isGM ? null : user?.character ?? null);
  return actor && ["character", "npc", "familiar"].includes(actor.type) ? actor : null;
}

/** Shown while no combat runs (the combat HUD takes over once one starts or opens). */
export function exploreWanted(actor, { combat = globalThis.game?.combat, hudOpen = false } = {}) {
  if (!actor || setting("enabled", true) === false || !setting("exploreBar", true) || hudOpen) return false;
  return !(combat?.started || (combat && combatantForActor(actor, combat)));
}

function activityList(actor) {
  const active = new Set(actor?.system?.exploration ?? []);
  const view = (slug, rest) => {
    const look = ACTIVITY_LOOK[slug] ?? null;
    return {
      icon: look?.icon ?? "fa-compass", line: look ? L(E(`Line.${look.line}`)) : "",
      note: look?.initiative ? (skillOf(actor, look.initiative)?.label ?? L(E("Stealth"))) : look?.note ? L(E(look.note)) : "",
      ...rest
    };
  };
  const owned = (actor?.itemTypes?.action ?? []).filter(item => (item.system?.traits?.value ?? []).includes("exploration"));
  const have = new Set(owned.map(item => item.slug ?? item.system?.slug));
  const list = owned.map(item => {
    const entry = view(item.slug ?? item.system?.slug, { id: item.id, uuid: "", name: item.name, on: active.has(item.id) });
    if (!entry.line) entry.line = conditionLine(item.system?.description?.value ?? "");
    return entry;
  });
  if (actor?.type === "character") {
    for (const [slug, id] of Object.entries(STANDARD_ACTIVITIES)) {
      if (!have.has(slug)) list.push(view(slug, { id: "", uuid: compendiumUuid(id), name: L(E(`Name.${ACTIVITY_LOOK[slug].line}`)), on: false }));
    }
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

function initiativeOf(actor) {
  const stat = actor?.system?.initiative?.statistic ?? "perception";
  const statistic = stat === "perception" ? actor?.perception : skillOf(actor, stat);
  const mod = actor?.initiative?.mod ?? statistic?.mod;
  return { stat, label: stat === "perception" ? L(E("Perception")) : (statistic?.label ?? stat), mod: mod === undefined || mod === null ? "" : signed(mod) };
}

function checkRows(actor) {
  const save = key => actor?.saves?.[key];
  const rows = [
    { id: "perception", label: L(E("Perception")), value: actor?.perception ? signed(actor.perception.mod) : "—", sub: rankLabel(rankOf(actor?.perception)), icon: "fa-eye", roll: Boolean(actor?.perception?.roll) }
  ];
  const ini = initiativeOf(actor);
  rows.push({ id: "initiative", label: L(E("Initiative")), value: ini.mod || "—", sub: ini.label, icon: "fa-dice-d20", roll: false, tip: F(E("InitiativeTip"), { skill: ini.label }) });
  const classDC = actor?.classDC ?? Object.values(actor?.classDCs ?? {})[0] ?? null;
  if (classDC) rows.push({ id: "class-dc", label: L(E("ClassDC")), value: String(classDC.dc?.value ?? classDC.value ?? "—"), sub: actor?.class?.name ?? "", icon: "fa-crosshairs", roll: Boolean(classDC.check?.roll ?? classDC.roll) });
  for (const key of ["fortitude", "reflex", "will"]) {
    const statistic = save(key);
    if (statistic) rows.push({ id: key, label: L(E(`Save.${key}`)), value: signed(statistic.mod), sub: rankLabel(rankOf(statistic)), icon: "fa-dice-d20", roll: Boolean(statistic.roll) });
  }
  return rows.map(row => ({ ...row, tip: row.tip ?? (row.roll ? F(E("RollTip"), { name: row.label }) : row.label) }));
}

function skillRows(actor) {
  const all = Object.entries(actor?.skills ?? {}).map(([slug, statistic]) => ({
    slug, label: statistic?.label ?? slug, mod: signed(statistic?.mod), rank: rankOf(statistic), rankLabel: rankLabel(rankOf(statistic)),
    trained: rankOf(statistic) > 0, lore: Boolean(statistic?.lore ?? slug.endsWith("-lore"))
  }));
  all.sort((a, b) => a.label.localeCompare(b.label));
  const core = all.filter(row => !row.lore);
  const half = Math.ceil(core.length / 2);
  // read down the first column, then the second, as the sheet lists them
  const columns = core.slice(0, half).flatMap((row, index) => [row, core[half + index]].filter(Boolean));
  return { core: columns, lore: all.filter(row => row.lore) };
}

function actionRows(actor, table) {
  const rows = [];
  for (const entry of table) {
    if (entry.macro) {
      if (typeof pf2eActions()?.[entry.macro] !== "function") continue;
      const statistic = entry.stat ? skillOf(actor, entry.stat) : null;
      rows.push({ id: entry.id, icon: entry.icon, label: L(E(`Act.${entry.macro}`)), sub: statistic ? statistic.label : L(E(`ActSub.${entry.macro}`)), mod: statistic ? signed(statistic.mod) : "" });
      continue;
    }
    if (!pf2eAction(entry.slug)) continue;
    const statistic = bestStat(actor, entry.stat);
    if (!statistic || rankOf(statistic) < (entry.rank ?? 0)) continue;
    rows.push({ id: entry.slug, icon: entry.icon, label: actionName(entry.slug, entry.slug), sub: statistic.label, mod: signed(statistic.mod), stat: statistic.slug ?? [].concat(entry.stat)[0] });
  }
  return rows;
}

function toolRows(actor) {
  const medicine = skillOf(actor, "medicine");
  const canTreat = rankOf(medicine) > 0 || (actor?.itemTypes?.feat ?? []).some(item => ["chirurgeon", "natural-medicine"].includes(item?.slug));
  const party = partyFor(actor);
  const hurt = [actor, ...partyMembers(party)].some(member => { const hp = hitPoints(member); return hp.max > 0 && hp.value < hp.max; });
  const hasParty = Boolean(globalThis.game?.actors?.party ?? party);
  return [
    { action: "exSheet", icon: "fa-file-lines", tip: L(E("Sheet")) },
    { action: "exParty", icon: "fa-users", tip: hasParty ? L(E("Party")) : L(E("NoParty")), disabled: !hasParty },
    { action: "exTreat", icon: "fa-kit-medical", disabled: !canTreat || !pf2eAction("treat-wounds"), due: canTreat && hurt,
      tip: canTreat ? F(E("TreatTip"), { mod: signed(medicine?.mod) }) : L(E("TreatNeeds")) },
    { action: "exRest", icon: "fa-bed", tip: L(E("RestTip")), disabled: typeof pf2eActions()?.restForTheNight !== "function" }
  ];
}

export function exploreContext(actor, state = {}) {
  if (!actor) return { actor: null };
  const hp = hitPoints(actor);
  const hero = heroPoints(actor);
  const level = actorLevel(actor);
  const className = actor.class?.name ?? "";
  const activities = activityList(actor);
  const current = activities.find(entry => entry.on) ?? null;
  const ini = initiativeOf(actor);
  const menu = MENUS.includes(state.menu) ? state.menu : "";
  const dying = number(actor.getCondition?.("dying")?.value);
  return {
    actor: true, menu, secret: Boolean(state.secret),
    // the public / secret switch where the click is a roll (Checks, Skills); downtime and exploration go through PF2e's own dialogs
    rolls: menu === "checks" || menu === "skills",
    card: {
      name: actor.name, img: actor.img, sub: className ? `${className} ${level}` : F("ARCHUD.ActionHud.PF2e.Creature", { level }),
      hero: hero ? Array.from({ length: hero.max }, (_, index) => ({ on: index < hero.value })) : [],
      heroTip: hero ? F("ARCHUD.ActionHud.PartyCards.HeroTip", { value: hero.value, max: hero.max }) : "",
      hp: { value: hp.value, max: hp.max, temp: hp.temp, percent: hp.max ? Math.round(Math.max(0, Math.min(1, hp.value / hp.max)) * 100) : 0,
        tip: hp.temp ? F(E("HpTempTip"), { value: hp.value, max: hp.max, temp: hp.temp }) : F(E("HpTip"), { value: hp.value, max: hp.max }) },
      conditions: memberConditions(actor), down: hp.value <= 0 || dying > 0
    },
    tools: toolRows(actor),
    kinds: [
      { id: "checks", icon: "fa-shield-halved", tip: L(E("ChecksTip")), open: menu === "checks" },
      { id: "skills", icon: "fa-dice-d20", tip: L(E("Skills")), open: menu === "skills" },
      { id: "downtime", icon: "fa-hourglass-half", tip: L(E("Downtime")), open: menu === "downtime" }
    ],
    activity: {
      name: current?.name ?? L(E("None")), icon: current?.icon ?? "fa-compass", open: menu === "explore",
      initiative: ini.mod, tip: current ? F(E("ActivityTip"), { name: current.name, line: current.line, skill: ini.label, mod: ini.mod }) : F(E("NoActivityTip"), { skill: ini.label, mod: ini.mod })
    },
    title: menu ? L(E(`Menu.${menu}`)) : "",
    checks: menu === "checks" ? checkRows(actor) : [],
    skills: menu === "skills" ? skillRows(actor) : null,
    downtime: menu === "downtime" ? actionRows(actor, DOWNTIME) : [],
    activities: menu === "explore" ? activities : [],
    exploreChecks: menu === "explore" ? actionRows(actor, EXPLORE_CHECKS) : []
  };
}

const rollOptions = secret => ({ event: composerEvent({ secret }), ...(secret ? { rollMode: "blindroll" } : {}) });

export class ArcExplore extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "archud-explore",
    tag: "section",
    classes: ["archud-explore"],
    window: { frame: false, positioned: false },
    actions: {
      exSheet: ArcExplore.#onSheet,
      exParty: ArcExplore.#onParty,
      exTreat: ArcExplore.#onTreat,
      exRest: ArcExplore.#onRest,
      exMenu: ArcExplore.#onMenu,
      exSecret: ArcExplore.#onSecret,
      exCheck: ArcExplore.#onCheck,
      exSkill: ArcExplore.#onSkill,
      exAct: ArcExplore.#onAct,
      exActivity: ArcExplore.#onActivity
    }
  };

  static PARTS = { bar: { template: TEMPLATE } };

  actor = null;
  state = { menu: "", secret: false };
  #outside = null;

  async _prepareContext() {
    return exploreContext(this.actor, this.state);
  }

  _onRender(context, options) {
    super._onRender(context, options);
    document.body?.classList.add("arc-explore-active");
    applyCurrentTheme(this.element, this.actor);
    this.syncScale();
    trimPortraits(this.element);
    // a click anywhere else closes an open menu
    if (!this.#outside && globalThis.document?.addEventListener) {
      this.#outside = event => {
        if (!this.state.menu || !this.element || this.element.contains(event.target)) return;
        this.state.menu = "";
        this.render({ parts: ["bar"] });
      };
      document.addEventListener("pointerdown", this.#outside, true);
    }
  }

  async close(options = {}) {
    if (this.#outside) document.removeEventListener?.("pointerdown", this.#outside, true);
    this.#outside = null;
    document.body?.classList.remove("arc-explore-active");
    return super.close({ animate: false, ...options });
  }

  syncScale() {
    if (!this.element?.style) return;
    const chosen = String(setting("actionHudScale", "auto") ?? "auto");
    const fixed = Number(chosen);
    const fit = window.innerHeight / 1080;
    const scale = chosen !== "auto" && Number.isFinite(fixed) && fixed > 0 ? fixed : Math.round(Math.max(0.5, Math.min(2, Number.isFinite(fit) ? fit : 1)) * 100) / 100;
    this.element.style.setProperty("--ex-scale", String(scale));
  }

  /** Show, refresh or hide for whoever's bar it is now. */
  async sync({ hudOpen = false } = {}) {
    const actor = exploreActor();
    if (!exploreWanted(actor, { hudOpen })) return this.rendered ? this.close() : null;
    if (actor !== this.actor) this.state = { menu: "", secret: this.state.secret };
    this.actor = actor;
    return this.render({ force: true });
  }

  static #onSheet() { this.actor?.sheet?.render?.(true); }

  static #onParty() { (globalThis.game?.actors?.party ?? partyFor(this.actor))?.sheet?.render?.(true); }

  static async #onTreat(event) {
    this.state.menu = "";
    await pf2eAction("treat-wounds")?.use?.({ actors: [this.actor], event });
  }

  static async #onRest(event) {
    await pf2eActions()?.restForTheNight?.({ actors: [this.actor], event });
  }

  static #onMenu(event, target) {
    const menu = target.dataset.menu;
    this.state.menu = this.state.menu === menu ? "" : menu;
    this.render({ parts: ["bar"] });
  }

  static #onSecret(event, target) {
    this.state.secret = target.dataset.secret === "1";
    this.render({ parts: ["bar"] });
  }

  static async #onCheck(event, target) {
    const id = target.dataset.check;
    const secret = this.state.secret || Boolean(event?.shiftKey);
    this.state.menu = "";
    this.render({ parts: ["bar"] });
    if (id === "perception") return this.actor?.perception?.roll?.(rollOptions(secret));
    if (id === "class-dc") {
      const statistic = this.actor?.classDC ?? Object.values(this.actor?.classDCs ?? {})[0];
      const roll = statistic?.check?.roll ?? statistic?.roll;
      return roll?.call(statistic?.check ?? statistic, rollOptions(secret));
    }
    return this.actor?.saves?.[id]?.roll?.(rollOptions(secret));
  }

  static async #onSkill(event, target) {
    const secret = this.state.secret || Boolean(event?.shiftKey);
    this.state.menu = "";
    this.render({ parts: ["bar"] });
    return skillOf(this.actor, target.dataset.skill)?.roll?.(rollOptions(secret));
  }

  static async #onAct(event, target) {
    const id = target.dataset.act;
    const stat = target.dataset.stat || undefined;
    this.state.menu = "";
    this.render({ parts: ["bar"] });
    const actions = pf2eActions();
    if (id === "earn-income") return actions?.earnIncome?.(this.actor);
    if (id === "craft") return actions?.craft?.({ actors: [this.actor], event });
    return pf2eAction(id)?.use?.({ actors: [this.actor], event, ...(stat ? { statistic: stat } : {}) });
  }

  /** One activity at a time, as on the party sheet's exploration tab; the current one clicked again clears it. */
  static async #onActivity(event, target) {
    let id = target.dataset.id;
    // one the sheet doesn't have yet: add it from PF2e's compendium, as dragging it onto the sheet would
    if (!id && target.dataset.uuid) {
      const source = await globalThis.fromUuid?.(target.dataset.uuid);
      const created = source ? await this.actor?.createEmbeddedDocuments?.("Item", [source.toObject()]) : null;
      id = created?.[0]?.id;
      if (!id) return;
    }
    const current = this.actor?.system?.exploration ?? [];
    const next = current.length === 1 && current[0] === id ? [] : [id];
    this.state.menu = "";
    await this.actor?.update?.({ "system.exploration": next });
    this.render({ parts: ["bar"] });
  }
}

let bar = null;
let pending = 0;

/** Debounced: token control and actor updates arrive in bursts. */
export function syncExplore({ hudOpen } = {}) {
  if (!bar) return;
  globalThis.clearTimeout?.(pending);
  pending = globalThis.setTimeout?.(() => bar.sync({ hudOpen: hudOpen ?? Boolean(globalThis.game?.arcHud?.hud?.rendered) }), 30) ?? 0;
}

export function registerExploreBar() {
  bar ??= new ArcExplore();
  game.arcHud = { ...(game.arcHud ?? {}), explore: bar, syncExplore };
  Hooks.once("ready", () => syncExplore());
  for (const hook of ["canvasReady", "controlToken", "createCombat", "deleteCombat", "updateCombat", "createCombatant", "deleteCombatant", "updateUser"]) Hooks.on(hook, () => syncExplore());
  Hooks.on("renderArcHud", () => syncExplore({ hudOpen: true }));
  Hooks.on("closeArcHud", () => syncExplore({ hudOpen: false }));
  const ours = actor => Boolean(bar.rendered && actor && bar.actor && (actor.uuid ?? actor.id) === (bar.actor.uuid ?? bar.actor.id));
  Hooks.on("updateActor", actor => { if (ours(actor)) bar.render({ parts: ["bar"] }); });
  for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, item => { if (ours(item?.parent ?? item?.actor)) bar.render({ parts: ["bar"] }); });
  window.addEventListener?.("resize", () => bar?.syncScale());
}
