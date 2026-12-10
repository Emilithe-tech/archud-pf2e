/**
 * The Action HUD's render context from live PF2e data, in the shapes Veilrunner's HUD templates expect
 * (hero, party, cards, rail, target). Synchronous: spell lists are collected first and passed in.
 */
import { SAVE_KEYS, number } from "./constants.mjs";
import { evaluateActionAvailability, resolvedCost } from "./availability.mjs";
import { FAVORITE_FILTERS, HUD_TABS, HUD_TIMING_FILTERS, OPEN_SEARCH_TABS, allActions, hudKindOf, hudTabActions, hudTimingOf, isRecallKnowledgeAction, spellGroupOf, spellGroups } from "./catalog.mjs";
import { chatContext, chatLogTools, chatTicker, messageModesContext } from "./chat.mjs";
import { discoverHudActions } from "./discovery.mjs";
import { combatantForActor, getCombatEconomy, isActiveCombatant, mapIndex } from "./economy.mjs";
import { getHeldActions } from "./held.mjs";
import { initiativeContext } from "./initiative.mjs";
import {
  activeConditions, actorLevel, armorClass, companionsFor, focusPoints, heldShield, heroPoints, hitPoints, partyFor, partyMembers, perceptionModifier, saveModifier, strikesOf, bundleEnv
} from "./pf2e.mjs";
import { getHudPreferences } from "./preferences.mjs";
import { situationalReason } from "./requirements.mjs";
import { loadedRounds } from "./execution.mjs";
import { getTargetIntelPresentation, healthPercent, qualitativeHealth } from "./target-intel.mjs";
import { getHudUndoHistory } from "./undo.mjs";
import { creatureCount, isCreature, rechargeLeft } from "./creature.mjs";
import { actionKind, bundleParts, coveredBy } from "./bundles.mjs";
import { turnOrder } from "./party.mjs";
import { dyingContext } from "./dying.mjs";

export const HOTKEY_CARDS = 10;
const CARD_MIN_WIDTH = 119; // the cards' width in the grid (board round 4: 119px tiles)
const CARD_GAP = 7;
const CARD_ROWS = 2;

export function cardColumnsFor(width) {
  return Math.max(5, Math.min(14, Math.floor((Number(width) - 24 + CARD_GAP) / (CARD_MIN_WIDTH + CARD_GAP)) || 5));
}

const whole = value => Math.max(0, Math.round(number(value)));
const percent = (value, max) => max > 0 ? Math.max(0, Math.min(100, value / max * 100)) : 0;
const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const P = key => `ARCHUD.ActionHud.PF2e.${key}`;
const signed = value => (number(value) >= 0 ? `+${number(value)}` : `−${Math.abs(number(value))}`);

export function actorToken(actor) {
  return combatantForActor(actor)?.token?.object ?? actor?.getActiveTokens?.()[0] ?? null;
}

const isStockArt = src => !src || String(src).startsWith("icons/svg/") || /mystery-man/i.test(String(src));
const firstArt = sources => sources.find(src => src && !isStockArt(src)) ?? sources.find(Boolean) ?? "";
const tokenArt = (actor, token) => (token?.document ?? token)?.texture?.src ?? actor?.prototypeToken?.texture?.src ?? "";

/** Large frames: the actor's portrait, then its token art. Real art always wins over Foundry's stand-in. */
export function actorArt(actor, token = null) {
  return firstArt([actor?.img, tokenArt(actor, token)]);
}

/** Small frames: the token's face first (it's cropped for a circle), then the portrait. */
export function actorFace(actor, token = null) {
  return firstArt([tokenArt(actor, token), actor?.img]);
}

export function tokenDistance(from, to) {
  if (!from?.center || !to?.center || !globalThis.canvas?.grid) return null;
  try {
    const distance = Number(globalThis.canvas.grid.measurePath([from.center, to.center]).distance);
    return Number.isFinite(distance) ? Math.round(distance) : null;
  } catch {
    return null;
  }
}

/* ---------- gauges ---------- */

function poolRow(key, label, pool, { extra = 0, extraKind = "", layer = false } = {}) {
  const value = whole(pool?.value), max = whole(pool?.max);
  return { key, label, layer, value, max, fill: percent(value, max), exact: true, extra: whole(extra), extraKind, extraPercent: percent(whole(extra), max), color: `var(--ah-c-${key})` };
}

/** The creature's own HP, held shield, Focus Points and Hero Points: always exact. */
export function heroGauges(actor) {
  const hp = hitPoints(actor);
  const shield = heldShield(actor);
  const focus = focusPoints(actor);
  const hero = heroPoints(actor);
  const layers = [{ ...poolRow("health", "ARCHUD.ActionHud.Pools.health", hp, { layer: true, extra: hp.temp, extraKind: "temp" }), icon: "fa-solid fa-heart" }];
  // "Raised" became "Shield" on the design board (round 1): the bar is the shield's HP either way.
  if (shield) layers.push({ ...poolRow("shields", P("Shield"), shield, { layer: true }), icon: "fa-solid fa-shield-halved" });
  const pools = focus ? [poolRow("mana", "ARCHUD.ActionHud.Pools.focus", focus)] : [];
  const resolve = hero ? {
    value: hero.value, max: hero.max, label: "ARCHUD.ActionHud.Pools.resolve", tooltip: "ARCHUD.ActionHud.Pools.ResolveTip",
    pips: Array.from({ length: hero.max }, (_, index) => ({ on: index < hero.value }))
  } : null;
  return { layers, pools, resolve };
}

/* ---------- hero and party ---------- */

function conditionIcons(actor) {
  return activeConditions(actor).map(condition => ({ id: condition.id, name: condition.value ? `${condition.name} ${condition.value}` : condition.name, img: condition.img, stacks: condition.value > 1 ? condition.value : 0 }));
}

/**
 * The hero's sidebar defenses (design board rounds 2–4): the AC shield and the three saves to roll, then Perception
 * (with a secret roll), the class DC and the spellcasting check, as the character sheet's sidebar shows them.
 */
function heroDefenses(actor) {
  const ac = armorClass(actor);
  const saves = SAVE_KEYS.map(key => {
    const value = saveModifier(actor, key);
    return { key, label: L(P(`SaveName.${key}`)), value: value === null ? "—" : signed(value) };
  });
  const perception = perceptionModifier(actor);
  const classDC = number(actor?.classDC?.dc?.value ?? actor?.system?.attributes?.classDC?.value) || null;
  const entry = [...(actor?.spellcasting ?? [])].find(candidate => candidate?.statistic?.dc?.value && !candidate.isRitual);
  const spell = entry ? { dc: number(entry.statistic.dc.value), mod: signed(number(entry.statistic.check?.mod ?? entry.statistic.mod)), entryId: entry.id } : null;
  return { ac: ac === null ? "—" : String(ac), saves, perception: perception === null ? "" : signed(perception), classDC, spell };
}

export function heroContext(actor) {
  const level = actorLevel(actor);
  const ac = armorClass(actor);
  const className = actor?.class?.name ?? "";
  const ancestry = actor?.ancestry?.name ?? "";
  const focus = focusPoints(actor);
  const hero = heroPoints(actor);
  const pips = (pool) => pool ? Array.from({ length: whole(pool.max) }, (_, index) => ({ on: index < whole(pool.value) })) : null;
  return {
    id: actor.id, name: actor.name, nameLong: String(actor.name ?? "").length > 14,
    art: actorArt(actor, actorToken(actor)),
    // Round 16 (Emily: "move the level # back to below the name in this format Level (var) (Species var) (class variable)"):
    // "Level 3 Human Fighter" — PF2e's ancestry is the species; a creature without one reads "Level 5".
    subtitle: [level === null || level === undefined ? "" : F("ARCHUD.ActionHud.Hero.Level", { level }), ancestry, className].filter(Boolean).join(" "), level,
    conditions: conditionIcons(actor),
    gauges: heroGauges(actor),
    focusPips: pips(focus), heroPips: pips(hero),
    defenses: heroDefenses(actor)
  };
}

export function partyContext(actor, { open = false, pins = [], composerMemberId = "" } = {}) {
  const members = partyMembers(partyFor(actor)).filter(member => member.id !== actor.id).map(member => {
    const hp = hitPoints(member);
    const share = percent(hp.value, hp.max);
    const dying = number(member.getCondition?.("dying")?.value);
    const down = hp.value <= 0 || dying > 0, low = !down && share <= 25, hurt = !down && share < 50;
    const status = down ? (dying ? F(P("Dying"), { value: dying }) : L("ARCHUD.ActionHud.Party.Down")) : L(low ? "ARCHUD.ActionHud.Party.LinkedLow" : hurt ? "ARCHUD.ActionHud.Party.Degraded" : "ARCHUD.ActionHud.Party.Linked");
    const ac = armorClass(member);
    return {
      id: member.id, name: member.name, img: actorFace(member, member.getActiveTokens?.()[0]), fidelity: "exact", exact: true,
      bars: [{ key: "health", label: "ARCHUD.ActionHud.Pools.health", share: Math.round(share), height: Math.max(2, Math.round(share / 100 * 16)), known: true }],
      numbers: [{ key: "health", short: "ARCHUD.ActionHud.Pools.Short.health", value: `${hp.value}/${hp.max}` }, ...(ac === null ? [] : [{ key: "armor", short: "ARCHUD.ActionHud.Pools.Short.armor", value: ac }])],
      look: qualitativeHealth(hp).label, alert: hurt, down, statusTone: down || low ? "bad" : "",
      pinned: pins.includes(member.id), open: member.id === composerMemberId,
      status, tip: F("ARCHUD.ActionHud.Party.Tip", { name: member.name, status: `${status} · ${hp.value}/${hp.max} HP` })
    };
  });
  const ordered = [...members].sort((a, b) => (b.down - a.down) || (b.alert - a.alert));
  const pinned = ordered.filter(member => member.pinned);
  // The whole party in a list above the hero while open. Pinned members sit on top of the composer area (live round 7,
  // Emily: "pinned party members are supposed to on top of the composer area when pinned").
  const row = member => ({ ...member, hp: member.numbers[0]?.value ?? "", share: member.bars[0]?.share ?? 0 });
  const list = open ? ordered.map(row) : [];
  return { open, count: members.length, members: ordered, list, pins: pinned.map(row), strip: [], pinned: pinned.length,
    stack: ordered.slice(0, 4), more: Math.max(0, ordered.length - 4), alerts: members.filter(member => member.alert || member.down).length };
}

/* ---------- cards ---------- */

/** "icons/x.webp" → "/icons/x.webp" (with Foundry's route prefix), so CSS custom properties find it. */
export function rootedUrl(src) {
  const value = String(src ?? "");
  if (!value || /^(?:[a-z]+:|\/)/i.test(value)) return value;
  return globalThis.foundry?.utils?.getRoute?.(value) ?? `/${value}`;
}

const KIND_ICONS = Object.freeze({
  weapon: "fa-solid fa-hand-fist", magic: "fa-solid fa-wand-magic-sparkles", skill: "fa-solid fa-dice-d20", consumable: "fa-solid fa-flask",
  ability: "fa-solid fa-medal", reaction: "fa-solid fa-rotate-left", macro: "fa-solid fa-terminal", action: "fa-solid fa-person-walking"
});

/** Chevrons for actions, the back arrow for a reaction, "free" for a free action; nothing for long casts. */
export function costOf(action, selections = {}) {
  const timing = hudTimingOf(action);
  if (timing === "reaction") return { reaction: true, count: 1 };
  if (timing === "free") return { free: true, count: 0 };
  if (action?.cost?.type === "long" || action?.cost?.type === "passive") return {};
  const count = Math.max(0, number(resolvedCost(action, selections).actions));
  return count ? { actions: true, count } : { free: true, count: 0 };
}

function strikeModifier(actor, action, economy) {
  const strike = strikesOf(actor).find(entry => entry.item?.id === action.itemId && entry.slug === action.strikeSlug);
  const variant = strike?.variants?.[Math.min(mapIndex(economy), (strike?.variants?.length ?? 1) - 1)];
  if (!strike) return "";
  if (["area-fire", "auto-fire"].includes(strike.type)) return "";
  return signed(number(strike.totalModifier) + number(variant?.penalty));
}

function cardDetail(actor, action, economy) {
  if (action.kind === "strike") {
    if (!action.ready) return { icon: "fa-regular fa-hand", text: "" };
    return { icon: "", text: strikeModifier(actor, action, economy) };
  }
  if (action.kind === "spell") {
    const usable = action.castOptions?.find(option => option.usable);
    if (action.isCantrip) return { icon: "", text: L(P("Cantrip")) };
    if (usable?.uses) return { icon: "", text: F(P("Uses"), { value: usable.uses.value, max: usable.uses.max }) };
    if (action.isFocus) return { icon: "", text: L(P("Focus")) };
    return { icon: "", text: F(P("Rank"), { rank: usable?.rank ?? action.rank }) };
  }
  if (action.kind === "item-action") {
    const rounds = rechargeLeft(actor, action.itemId);
    if (rounds > 0) return { icon: "fa-solid fa-hourglass-half", text: F(P("Recharging"), { rounds }) };
  }
  if (action.kind === "consumable" && action.quantity > 1) return { icon: "", text: F(P("Quantity"), { count: action.quantity }) };
  if (action.frequency?.max) return { icon: "fa-solid fa-hourglass-half", text: F(P("Uses"), { value: action.frequency.value, max: action.frequency.max }) };
  if (action.kind === "system-action" && action.statistics?.length === 1) {
    const statistic = action.statistics[0] === "perception" ? actor?.perception : actor?.skills?.[action.statistics[0]];
    if (Number.isFinite(Number(statistic?.mod))) return { icon: "", text: signed(statistic.mod) };
  }
  return null;
}

/** A spell card's band names its group: Cantrip, Rank 2, Focus. */
function spellBand(action) {
  const group = spellGroupOf(action);
  if (group === "cantrip") return L(P("Cantrip"));
  if (group === "focus") return L(P("Focus"));
  return F(P("Rank"), { rank: group.slice(5) });
}

export function cardView(actor, action, index, economy) {
  const kind = hudKindOf(action);
  const owner = action.ownerActor ?? actor;
  const availability = evaluateActionAvailability({ actor: owner, action, selections: {} });
  const usable = availability.available || action.configurable;
  const situational = situationalReason(owner, action);
  const img = action.img && !String(action.img).startsWith("icons/svg/") ? action.img : "";
  const view = {
    id: action.id, name: action.name, img, icon: KIND_ICONS[kind],
    kind, kindLabel: action.kind === "spell" ? spellBand(action) : `ARCHUD.ActionHud.Kinds.${kind}`, hotkey: "", cost: costOf(action), detail: cardDetail(owner, action, economy),
    disabled: (!usable || Boolean(situational)) && kind !== "macro", reason: !availability.available ? availability.reason : situational, pinned: false
  };
  // Held by the activity in progress (the Strikes of Flurry of Blows): already paid for.
  if (economy?.bundle && view.cost?.actions && coveredBy(economy.bundle, actionKind(action, {}), action, bundleEnv(owner))) {
    view.cost = { free: true, count: 0 };
    view.partOf = economy.bundle.name;
    if (!view.reason) view.reason = F("ARCHUD.ActionHud.Bundle.PartOf", { name: economy.bundle.name });
  }
  // Strikes are art-forward tiles with the attack bonus at the current MAP step.
  if (action.kind === "strike" && action.ready) {
    view.art = true;
    view.bonus = view.detail?.text ?? "";
    view.mapStep = L(P(`Attack${Math.min(mapIndex(economy), 2) + 1}`));
    const strike = strikesOf(owner).find(entry => entry.item?.id === action.itemId && entry.slug === action.strikeSlug);
    const rounds = loadedRounds(strike?.ammunition);
    // A weapon that can't fire keeps its MAP label; "Not loaded" is a warning strip on the art (design board rounds 3–4).
    if (strike?.ammunition?.requiresReload && rounds.capacity && !rounds.count) view.notLoaded = L(P("NotLoaded"));
    view.detail = null;
  }
  // Cards whose only picture is PF2e's generic action-cost icon drop it (round 3).
  view.genericIcon = /systems\/pf2e\/icons\/actions\//.test(img);
  // A url() in a custom property resolves against the stylesheet that reads it (styles/), not the page: make it rooted.
  view.artUrl = rootedUrl(view.img ?? img);
  // A spell's uses as pips, like Hero Points (round 1).
  const uses = action.kind === "spell" && !action.isCantrip ? action.castOptions?.find(option => option.usable)?.uses : null;
  if (uses && whole(uses.max) <= 6) view.slots = Array.from({ length: whole(uses.max) }, (_, index) => ({ on: index < whole(uses.value) }));
  // A spell that takes 1 to 3 actions (Heal) shows the range of glyphs (round 3).
  if (action.cost?.variable && number(action.cost.max) > number(action.cost.min)) view.costRange = { min: { actions: true, count: number(action.cost.min) }, max: { actions: true, count: number(action.cost.max) } };
  return view;
}

/** Pages of cards. A strike tile stands two rows tall, so it fills two of a page's cells. */
function pageOf(list, state = {}) {
  const columns = Math.max(5, number(state.columns, 5));
  const size = columns * CARD_ROWS;
  const pages = [];
  let current = [], used = 0;
  for (const card of list) {
    const weight = card?.art ? CARD_ROWS : 1;
    if (used + weight > size && current.length) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(card);
    used += weight;
  }
  if (current.length || !pages.length) pages.push(current);
  const page = Math.max(0, Math.min(pages.length - 1, number(state.page)));
  return { cards: pages[page], total: list.length, page, pages: pages.length, paged: pages.length > 1, columns,
    pageLabel: F("ARCHUD.ActionHud.Cards.Page", { page: page + 1, pages: pages.length }), empty: !list.length,
    // Dec 2 (Emily picked board Round 33 · 2): a scrollbar beside the cards; the thumb is this page's share of the list.
    pageTip: F("ARCHUD.ActionHud.Cards.PageOf", { page: page + 1, pages: pages.length }),
    pageList: pages.map((_, index) => ({ index, on: index === page, label: F("ARCHUD.ActionHud.Cards.PageOf", { page: index + 1, pages: pages.length }) })),
    lastPage: page >= pages.length - 1,
    thumb: { top: Math.round(page / pages.length * 1000) / 10, height: Math.round(1000 / pages.length) / 10 } };
}

/* ---------- the Proficiencies tab (design board round 5): every skill and Lore as a check to roll ---------- */

const RANK_COLOURS = Object.freeze(["#424242", "#171f69", "#3c005e", "#664400", "#5e0000"]);
const RANK_NAMES = Object.freeze(["untrained", "trained", "expert", "master", "legendary"]);

/** Skills and Lores, alphabetical with Lores last, each with its modifier and proficiency rank. */
export function proficiencyChecks(actor) {
  return Object.entries(actor?.skills ?? {}).map(([slug, skill]) => {
    const rank = Math.max(0, Math.min(4, Math.round(number(skill?.rank))));
    const mod = Number(skill?.mod ?? skill?.check?.mod);
    return { slug, name: skill?.label ?? slug, lore: Boolean(skill?.lore), rank, mod: Number.isFinite(mod) ? mod : null };
  }).filter(check => check.mod !== null).sort((a, b) => Number(a.lore) - Number(b.lore) || a.name.localeCompare(b.name));
}

function proficiencyCards(actor, state) {
  const filter = ["skills", "lore"].includes(state.profFilter) ? state.profFilter : "all";
  const query = state.searchOpen ? String(state.query ?? "").toLowerCase() : "";
  const checks = proficiencyChecks(actor).filter(check => (filter === "all" || (filter === "lore") === check.lore) && (!query || check.name.toLowerCase().includes(query)));
  return checks.map(check => {
    const rankLabel = L(`ARCHUD.ActionHud.PF2e.Rank_${RANK_NAMES[check.rank]}`);
    return {
      id: `check:${check.slug}`, check: check.slug, name: check.name, kind: "check", rank: check.rank, dc: RANK_COLOURS[check.rank], lore: check.lore,
      kindLabel: rankLabel, icon: check.lore ? "fa-solid fa-book" : "fa-solid fa-dice-d20", hotkey: "", cost: { free: false, count: 0 },
      detail: { icon: "", text: signed(check.mod) }, reason: F("ARCHUD.ActionHud.PF2e.RollCheckTip", { name: check.name, rank: rankLabel.toLowerCase() })
    };
  });
}

export function cardsContext(actor, actions, state, preferences, economy) {
  const tab = HUD_TABS.some(entry => entry.id === state.tab) ? state.tab : "favorites";
  if (tab === "proficiencies") {
    const page = pageOf(proficiencyCards(actor, state), state);
    page.cards = page.cards.map((view, index) => ({ ...view, hotkey: index < HOTKEY_CARDS ? (index + 1) % 10 : "" }));
    return page;
  }
  if (tab === "saved") {
    const saved = preferences.saved.map((entry, index) => ({
      id: entry.id, saved: true, name: entry.name || F("ARCHUD.ActionHud.Saved.Unnamed", { count: entry.steps.length }),
      icon: "fa-solid fa-bookmark", kind: "saved", kindLabel: "ARCHUD.ActionHud.Kinds.saved", hotkey: index < HOTKEY_CARDS ? (index + 1) % 10 : "",
      cost: { actions: true, count: entry.steps.reduce((total, step) => total + number(actions.find(action => action.id === step.actionId)?.cost?.actions), 0) },
      detail: { icon: "", text: F("ARCHUD.ActionHud.Saved.Steps", { count: entry.steps.length }) }
    }));
    return pageOf(saved, state);
  }
  const spellRank = spellGroups(actions).includes(state.spellRank) ? state.spellRank : "all";
  // Skills, Feats, Items, Macros: no Action / Reaction / Free filter, the search always open (OPEN_SEARCH_TABS, Dec 7).
  const open = OPEN_SEARCH_TABS.includes(tab);
  const favorite = FAVORITE_FILTERS.includes(state.favFilter) ? state.favFilter : "all";
  const listed = hudTabActions(actions, { tab, timing: open ? "all" : state.timing, favorite, spellRank, query: state.searchOpen || open ? state.query : "", pins: preferences.pins, recent: preferences.recent });
  let views = listed.map(action => {
    try {
      return { ...cardView(actor, action, 0, economy), pinned: preferences.pins.includes(action.id) };
    } catch (error) {
      console.warn(`archud-pf2e | The Action HUD couldn't read ${action.name}`, error);
      return { id: action.id, name: action.name, icon: KIND_ICONS.action, kind: "action", kindLabel: "ARCHUD.ActionHud.Kinds.action", hotkey: "",
        cost: { free: true, count: 0 }, detail: null, disabled: true, reason: L("ARCHUD.ActionHud.Cards.Unreadable") };
    }
  });
  // What you can do right now comes first. Favorites keep the order you pinned them in; spells stay grouped by rank.
  if (!["favorites", "spells"].includes(tab)) views = [...views.filter(view => !view.disabled), ...views.filter(view => view.disabled)];
  const page = pageOf(views, state);
  page.cards = page.cards.map((view, index) => ({ ...view, hotkey: index < HOTKEY_CARDS ? (index + 1) % 10 : "" }));
  return page;
}

/* ---------- turn, economy, rail ---------- */

export function turnContext(actor) {
  const combat = globalThis.game?.combat;
  const combatant = combatantForActor(actor, combat);
  const inCombat = Boolean(combat && combatant);
  const yours = Boolean(inCombat && combat.started && isActiveCombatant(combatant, combat));
  const control = Boolean(inCombat && (globalThis.game?.user?.isGM || combatant.isOwner));
  const state = !inCombat ? "out" : yours ? "yours" : "waiting";
  return { state, inCombat, label: `ARCHUD.ActionHud.Turn.${state}`, tooltip: "", canEnd: yours && control, canUndo: false, yours, bundle: yours && control ? bundleContext(actor, getCombatEconomy(actor, combat)) : null };
}

/**
 * The turn bar's middle while an activity is in progress: a note of what it still gives and on what condition. Nothing to
 * press: the HUD charges nothing for those actions and drops the note by itself (Emily, Dec 3: "as a conditional
 * disclaimer - but the hud takes care of everything automatically").
 */
const B = key => `ARCHUD.ActionHud.Bundle.${key}`;
/** What an activity holds, each piece with its condition in a few words ("if an enemy is in reach"). */
export function bundlePartViews(bundle, env) {
  const short = cond => {
    if (!cond) return "";
    if (cond.type === "reach") return L(B("IfReach"));
    if (cond.type === "result") return L(B(`${cond.want === "crit" ? "Crit" : cond.want === "failure" ? "Fail" : "Pass"}${cond.attack ? "Attack" : "Check"}`));
    const text = cond.text.charAt(0).toLowerCase() + cond.text.slice(1);
    return text.length > 44 ? `${text.slice(0, 43).trimEnd()}…` : text;
  };
  return bundleParts(bundle, env).map(part => ({ text: part.text, cond: short(part.cond), locked: part.locked, full: part.cond?.text ?? "" }));
}

function bundleContext(actor, economy) {
  const bundle = economy?.bundle;
  if (!bundle) return null;
  const parts = bundlePartViews(bundle, bundleEnv(actor));
  if (!parts.length) return null;
  // (the tooltip is HTML: names and rules text go in escaped)
  const esc = text => String(text ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const lines = [esc(F(B("Tip"), { name: bundle.name })), ...parts.filter(part => part.full).map(part => esc(`${part.text}: ${part.full}.`))];
  return { name: bundle.name, parts, tip: lines.join("<br>") };
}

/** The Stride ruler: one box per square (5 ft), two per box past 18, filled while still to spend. */
export function movementTrack(economy, unit = number(globalThis.canvas?.grid?.distance, 5) || 5) {
  const step = Math.max(1, unit);
  const maximum = Math.max(step, number(economy?.speed, 25));
  const remaining = Math.min(maximum, Math.max(0, number(economy?.movement, maximum)));
  const units = Math.ceil(maximum / step);
  const used = Math.max(0, units - Math.ceil(remaining / step));
  const perBox = units > 18 ? 2 : 1;
  const boxes = Array.from({ length: Math.ceil(units / perBox) }, (_, index) => {
    const first = index * perBox;
    const capacity = Math.min(perBox, units - first);
    return { filled: Math.min(capacity, Math.max(0, used - first)) < capacity };
  });
  return { boxes, remaining: Math.floor(remaining), maximum };
}

export function economyContext(actor) {
  const economy = getCombatEconomy(actor);
  if (!economy) return null;
  const index = mapIndex(economy);
  return {
    actions: { left: economy.actions, max: economy.limits.actions, pips: Array.from({ length: Math.max(economy.limits.actions, economy.actions) }, (_, i) => ({ on: i < economy.actions })) },
    reactions: { left: economy.reactions, max: economy.limits.reactions, pips: Array.from({ length: Math.max(economy.limits.reactions, economy.reactions) }, (_, i) => ({ on: i < economy.reactions })) },
    movement: movementTrack(economy),
    attacks: economy.attacks,
    map: { index, label: index ? F(P("Map"), { value: index === 1 ? "−5" : "−10" }) : L(P("MapNone")), tooltip: F(P("MapTip"), { count: economy.attacks }) },
    notes: (economy.notes ?? []).join(" · ")
  };
}

export function tabsContext(actions, state, preferences) {
  // A creature's first tab is All (the GM's creature panel, board rounds 20–33) instead of Favorites.
  if (isCreature(state.actor)) {
    return [{ id: "all", icon: "fa-solid fa-layer-group", label: "ARCHUD.ActionHud.Tabs.all", count: creatureCount(state.actor), active: state.tab === "all", empty: !creatureCount(state.actor), end: false, first: true },
      ...tabsFor(actions, state, preferences).filter(tab => tab.id !== "favorites")];
  }
  // …and a character's too (board Round 40): everything it can do in one place, Favorites right after it.
  const count = allActions(actions).length;
  return [{ id: "all", icon: "fa-solid fa-layer-group", label: "ARCHUD.ActionHud.Tabs.all", count, active: state.tab === "all", empty: !count, end: false, first: true },
    ...tabsFor(actions, state, preferences)];
}

function tabsFor(actions, state, preferences) {
  return HUD_TABS.map(tab => {
    const count = tab.id === "saved" ? preferences.saved.length : tab.id === "proficiencies" ? proficiencyChecks(state.actor).length
      : hudTabActions(actions, { tab: tab.id, timing: "all", pins: preferences.pins, recent: preferences.recent }).length;
    return { id: tab.id, icon: tab.icon, label: `ARCHUD.ActionHud.Tabs.${tab.id}`, count, active: tab.id === state.tab, empty: !count, end: tab.id === "macros" };
  }).filter(tab => tab.id !== "companions" || tab.count);
}

const TIMING_MARKS = Object.freeze({ actions: { cost: { actions: true, count: 1 } }, reactions: { cost: { reaction: true, count: 1 } }, free: { icon: "fa-solid fa-feather" } });

export function timingContext(state, actions = []) {
  if (state.tab === "proficiencies") {
    const current = ["skills", "lore"].includes(state.profFilter) ? state.profFilter : "all";
    return ["all", "skills", "lore"].map(id => ({ id, label: id === "all" ? "ARCHUD.ActionHud.Timing.all" : `ARCHUD.ActionHud.PF2e.ProfFilter.${id}`, active: current === id, action: "setProfFilter" }));
  }
  if (state.tab === "spells") {
    const groups = spellGroups(actions);
    const current = groups.includes(state.spellRank) ? state.spellRank : "all";
    const label = group => group === "cantrip" ? L(P("Cantrips")) : group === "focus" ? L(P("Focus")) : F(P("Rank"), { rank: group.slice(5) });
    return [{ id: "all", label: "ARCHUD.ActionHud.Timing.all", active: current === "all", action: "setSpellRank" },
      ...groups.map(group => ({ id: group, label: label(group), active: current === group, action: "setSpellRank" }))];
  }
  if (state.tab === "favorites") {  // Recent or Favorited instead of Action / Reaction / Free (Dec 7)
    const current = FAVORITE_FILTERS.includes(state.favFilter) ? state.favFilter : "all";
    const icons = { recent: "fa-solid fa-clock-rotate-left", favorited: "fa-solid fa-star" };
    return FAVORITE_FILTERS.map(id => ({ id, label: id === "all" ? "ARCHUD.ActionHud.Timing.all" : `ARCHUD.ActionHud.Favorites.${id}`, active: current === id, action: "setFavFilter", icon: icons[id] ?? "" }));
  }
  return HUD_TIMING_FILTERS.map(id => ({ id, label: `ARCHUD.ActionHud.Timing.${id}`, active: id === state.timing, ...(TIMING_MARKS[id] ?? {}) }));
}

/* ---------- target ---------- */

export function targetContext(actor, presentation, token) {
  if (!presentation?.selected) return { selected: false };
  const health = presentation.health ?? {};
  const rows = health.visible ? [health.exact
    ? { key: "health", label: "ARCHUD.ActionHud.Pools.health", layer: true, exact: true, value: health.value, max: health.max, fill: percent(health.value, health.max), extra: whole(health.temp), extraKind: "temp", extraPercent: percent(whole(health.temp), health.max), color: "var(--ah-c-health)" }
    : { key: "health", label: "ARCHUD.ActionHud.Pools.health", layer: true, exact: false, state: health.state, fill: health.percent, color: "var(--ah-c-health)" }] : [];
  const unknown = L(P("Unknown"));
  const stats = [
    { key: "ac", label: L(P("Saves.ac")), value: presentation.ac ?? unknown, known: presentation.ac !== null && presentation.ac !== undefined },
    ...(presentation.saves ?? []).map(save => ({ key: save.key, label: L(P(`Saves.${save.key}`)), value: save.known ? signed(save.value) : unknown, known: save.known }))
  ];
  const iwr = (presentation.iwrRows ?? []).map(row => ({ key: row.key, label: L(P(`Iwr.${row.key}`)), known: row.known, text: row.known ? (row.entries.length ? row.entries.join(", ") : L(P("None"))) : unknown }));
  // The sidebar layout (design board round 2): the AC shield and the saves, then the IWR rows as the sheet's tags.
  // Not known yet reads "?" as it does in Intel; a dash read as "none" to a player (testing, Dec 10).
  const defense = {
    ac: stats[0].known ? String(stats[0].value) : unknown,
    saves: stats.slice(1).map(stat => ({ label: L(P(`SaveName.${stat.key}`)), value: stat.known ? stat.value : unknown, unk: !stat.known }))
  };
  const tags = (presentation.iwrRows ?? []).map(row => ({ label: L(P(row.key[0].toUpperCase() + row.key.slice(1))), known: row.known, none: row.known && !row.entries.length, entries: row.known ? row.entries : [] }));
  const distance = tokenDistance(actorToken(actor), token);
  const units = globalThis.canvas?.scene?.grid?.units || "ft";
  // A PC reads like the hero panel ("Fighter 1"); everything else "Creature 4".
  const className = presentation.actor?.type === "character" ? presentation.actor.class?.name ?? "" : "";
  const level = presentation.level === null || presentation.level === undefined ? "" : className ? `${className} ${presentation.level}` : F(P("Creature"), { level: presentation.level });
  return {
    selected: true, name: presentation.name, nameLong: String(presentation.name ?? "").length > 14, img: presentation.actor ? actorArt(presentation.actor, token) : presentation.img, rows, stats, iwr, defense, tags,
    subtitle: [level, distance === null ? "" : `${distance} ${units}`].filter(Boolean).join(" · "),
    distance, live: false, intelTip: F(P("IntelTip"), { mode: presentation.modeLabel ?? "" }),
    conditions: (presentation.conditions ?? []).map(condition => ({ id: condition.id, name: condition.value ? `${condition.name} ${condition.value}` : condition.name, img: condition.img, stacks: condition.value > 1 ? condition.value : 0 })),
    multiple: presentation.multiple, count: presentation.count
  };
}

/* ---------- everything the HUD shows ---------- */

/** The actor's actions plus its companions' (tagged with the companion, so they run as that creature). */
export function hudActions(actor, { spellData = [], user = globalThis.game?.user } = {}) {
  const own = discoverHudActions(actor, { user, spellData });
  const companions = companionsFor(actor).flatMap(companion => discoverHudActions(companion, { includeMacros: false })
    .map(action => ({ ...action, id: `${companion.id}:${action.id}`, baseId: action.id, actorUuid: companion.uuid, ownerActor: companion, name: `${action.name}`, tags: [...action.tags, companion.name], category: companion.name })));
  return [...own, ...companions];
}

export function buildHudContext(actor, state = {}, { spellData = [] } = {}) {
  const user = globalThis.game?.user;
  const preferences = getHudPreferences(actor);
  const tokens = (state.targetTokens ?? [...(user?.targets ?? [])]).filter(Boolean);
  const token = tokens[0] ?? null;
  const presentation = { ...getTargetIntelPresentation(token, { viewerActor: actor, user }), count: tokens.length, multiple: tokens.length > 1 };
  const actions = hudActions(actor, { spellData, user });
  const rawEconomy = getCombatEconomy(actor);
  const economy = economyContext(actor);
  const held = getHeldActions(actor);
  const history = getHudUndoHistory(actor);
  const combatId = String(globalThis.game?.combat?.id ?? "");
  const planned = preferences.prepared.filter(entry => !entry.combatId || entry.combatId === combatId);
  const recall = actions.find(action => isRecallKnowledgeAction(action) && !action.actorUuid) ?? null;
  const turn = turnContext(actor);
  // Round 53 · 2: while dying, dying and wounded with Heroic Recovery and the recovery check, where the saves are.
  const hero = heroContext(actor);
  hero.dying = dyingContext(actor, { recovery: state.recovery ?? null, turn });
  hero.down = Boolean(hero.dying) || (hitPoints(actor).max > 0 && hitPoints(actor).value <= 0);
  return {
    actor, preferences, actions, token, tokens, target: token?.actor ?? null, presentation, economy, rawEconomy,
    hero,
    party: partyContext(actor, { open: state.partyOpen === true, pins: preferences.partyPins, composerMemberId: state.mid === "composer" && state.composer?.kind === "member" ? state.composer.memberId : "" }),
    turn,
    turnTab: turnOrder(actor, rawEconomy),
    tabs: tabsContext(actions, { ...state, actor }, preferences),
    activeTab: HUD_TABS.map(tab => ({ ...tab, label: `ARCHUD.ActionHud.Tabs.${tab.id}` })).find(tab => tab.id === state.tab) ?? { ...HUD_TABS[0], label: "ARCHUD.ActionHud.Tabs.favorites" },
    timing: OPEN_SEARCH_TABS.includes(state.tab) ? [] : timingContext(state, actions),
    cards: state.mid === "composer" ? null : cardsContext(actor, actions, state, preferences, rawEconomy),
    targetView: targetContext(actor, presentation, token),
    initiative: initiativeContext(actor, state),
    rtab: state.rtab === "chat" ? "chat" : "target",
    chat: state.rtab === "chat" ? chatContext(state) : null,
    ticker: state.rtab === "chat" ? null : chatTicker(state),
    unread: Math.max(0, number(state.unread)),
    messageModes: state.rtab === "chat" ? messageModesContext() : [],
    chatTools: state.rtab === "chat" ? chatLogTools() : null,
    counts: { held: held.length, plan: planned.length, history: history.length },
    held, planned, history,
    shortcuts: { recall: recall && presentation.selected && presentation.actor?.type === "npc" ? recall.id : "", scan: presentation.selected ? "target" : "" }
  };
}
