/**
 * An activity's actions as cards. An activity that holds other actions (Sudden Charge: two Strides and a melee Strike
 * for 2 actions) shows them in its composer, one card per action, the size of a Strike's card: a movement card with its
 * distance, and an Add action card that asks for the action (a Strike, from the Strikes tab). Using the activity opens
 * its parts (bundles.mjs); each card then shows whether its part is used, still there, or waiting on a condition, until
 * the activity is completed.
 */
import { number, setting } from "./constants.mjs";
import { MANY, MOVE_KINDS, actionKind, creditState, ikonFits, kindName, liveBundle, openingBundle } from "./bundles.mjs";
import { hudTabOf } from "./catalog.mjs";
import { landSpeed } from "./pf2e.mjs";

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const A = key => `ARCHUD.ActionHud.Activity.${key}`;

const isMove = credit => credit.kinds.every(kind => kind === "move" || MOVE_KINDS.includes(kind));

/** What an activity item holds, as it opens when used; null for an action that holds nothing. */
export function activityOf(actor, item) {
  if (!item || setting("trackBundles", true) === false) return null;
  const opened = openingBundle(actor, { item });
  return opened?.credits?.length ? opened : null;
}

/** One slot per action the activity holds ("Stride twice": two). An unlimited part is one slot. */
export function activitySlots(activity) {
  const slots = [];
  (activity?.credits ?? []).forEach((credit, index) => {
    const count = number(credit.count) >= MANY ? 1 : Math.max(1, number(credit.count));
    for (let nth = 0; nth < count; nth++) {
      slots.push({ slot: slots.length, credit: index, nth, kinds: [...credit.kinds], only: String(credit.only ?? ""), ikon: String(credit.ikon ?? ""), ikonName: String(credit.ikonName ?? ""), cond: credit.cond ?? null, move: isMove(credit), many: number(credit.count) >= MANY });
    }
  });
  return slots;
}

/** The turn's activity if it is this item's (running or done), else null. */
export function activityBundle(bundle, item) {
  return bundle && item && String(bundle.itemId ?? "") === String(item.id ?? "") ? bundle : null;
}

/**
 * Where each slot stands: "plan" before the activity is used; then "used", "open", "locked" (its condition isn't met
 * yet) or "gone" (given up, or its condition can no longer be met).
 */
export function slotStates(activity, bundle, { started = false, env = null } = {}) {
  const slots = activitySlots(activity);
  if (!bundle) return slots.map(() => (started ? "gone" : "plan"));
  // The stored parts in the order they were opened; a part ruled out is dropped, so they are matched by what they hold.
  const pool = (bundle.credits ?? []).map(credit => ({ credit, taken: false }));
  const standing = (activity.credits ?? []).map(credit => {
    const entry = pool.find(candidate => !candidate.taken && candidate.credit.kinds.join("|") === credit.kinds.join("|"));
    if (entry) entry.taken = true;
    return entry?.credit ?? null;
  });
  return slots.map(slot => {
    const found = standing[slot.credit];
    if (!found) return "gone";
    if (slot.many) return bundle.spent ? "gone" : "open";
    if (slot.nth < number(found.used)) return "used";
    if (bundle.spent || number(found.count) <= 0) return "gone";
    const state = creditState(found, bundle, env);
    return state === "dead" ? "gone" : state;
  });
}

/** Whether an action can fill a slot: the kind it names, "a melee Strike" isn't a shot with the bow, and a Strike "with
 * the Titan's Breaker" is made with that ikon. */
export function slotFits(slot, action) {
  if (!slot || !action) return false;
  const kind = actionKind(action, {});
  if (!slot.kinds.includes(kind)) return false;
  if (kind === "strike" && slot.only === "melee" && action.melee === false) return false;
  if (kind === "strike" && slot.only === "ranged" && action.melee === true) return false;
  if (kind === "strike" && !ikonFits(action, slot.ikon)) return false;
  return true;
}

/** The HUD tab an Add action card sends the player to: Strikes for a Strike, otherwise wherever the first that fits lives. */
export function pickTab(slot, actions = []) {
  if (slot?.kinds?.includes("strike")) return "strikes";
  if (slot?.kinds?.includes("spell")) return "spells";
  const first = actions.find(action => !action.actorUuid && slotFits(slot, action));
  return first ? hudTabOf(first) : "basic";
}

/** A slot's single answer when there is nothing to pick (Raise a Shield): the one action of that kind. */
function onlyAction(slot, actions) {
  if (slot.kinds.length !== 1 || ["strike", "spell"].includes(slot.kinds[0])) return null;
  const fits = actions.filter(action => !action.actorUuid && slotFits(slot, action));
  return fits.length === 1 ? fits[0] : null;
}

/** The action that fills a slot: the one picked for it, or the only one there is; null while it waits for a pick. */
export function slotAction(slot, actions = [], picked = "") {
  return actions.find(action => action.id === picked && slotFits(slot, action)) ?? onlyAction(slot, actions);
}

/** How far a movement part goes: a Step is 5 feet, a Leap 10, a Stride the Speed (a Fly or Swim its own Speed). */
function moveFeet(actor, kind) {
  if (kind === "step") return 5;
  if (kind === "leap") return 10;
  const other = (actor?.system?.movement?.speeds ?? {})[kind]?.value ?? (actor?.system?.attributes?.speed?.otherSpeeds ?? []).find(speed => speed?.type === kind)?.total;
  return Number(other) > 0 ? Number(other) : landSpeed(actor);
}

const LIMIT = Object.freeze({ melee: A("Melee"), ranged: A("Ranged"), unarmed: A("Unarmed") });

/**
 * The activity's cards. `cardOf(action)` is the HUD's own card for an action (projection.cardView), so a picked Strike
 * looks exactly as it does on the Strikes tab.
 */
export function activityCards(actor, activity, { picks = {}, states = [], actions = [], cardOf = null, why = "" } = {}) {
  const slots = activitySlots(activity);
  return slots.map((slot, index) => {
    const state = states[index] ?? "plan";
    const used = state === "used";
    const unusable = state === "gone" || state === "locked";
    const reason = state === "locked" ? why : state === "gone" ? L(A("Gone")) : "";
    const band = String(index + 1);
    if (slot.move) {
      const kind = slot.kinds.find(entry => entry !== "move") ?? "stride";
      return {
        id: `act:move:${index}`, act: "move", kind: "action", kindLabel: A("Movement"), hotkey: band, art: true, artIcon: "fa-solid fa-person-walking", img: "", artUrl: "",
        bonus: String(moveFeet(actor, kind)), mapStep: L(A("Feet")), name: slot.kinds.filter(entry => entry !== "move").map(entry => kindName(entry, false)).join(" or ") || kindName("stride", false),
        cost: { free: true, count: 0 }, used, disabled: unusable, reason
      };
    }
    const picked = slotAction(slot, actions, picks?.[index]);
    if (picked && cardOf) {
      return { ...cardOf(picked), id: `act:use:${index}`, act: "use", slot: index, hotkey: band, cost: { free: true, count: 0 }, used, disabled: unusable || used, reason: reason || (used ? L(A("Used")) : ""), pinned: false, partOf: activity.name };
    }
    const strike = slot.kinds.includes("strike");
    const limit = strike ? (slot.ikonName || (LIMIT[slot.only] ? L(LIMIT[slot.only]) : "")) : slot.kinds.length <= 2 ? slot.kinds.map(kind => kindName(kind, false)).join(" or ") : "";
    return {
      id: `act:pick:${index}`, act: "pick", kind: strike ? "weapon" : "action", kindLabel: `ARCHUD.ActionHud.Kinds.${strike ? "weapon" : "action"}`, hotkey: band,
      art: true, add: true, img: "", artUrl: "", name: L(A("AddAction")), limit, cost: {}, used, disabled: unusable, reason
    };
  });
}

/** The cards for the turn's running activity, for the front of the card grid; null when none is running. */
export function runningActivity(actor, bundle, { picks = {}, actions = [], cardOf = null, env = null } = {}) {
  const live = liveBundle(bundle);
  const item = live?.itemId ? actor?.items?.get?.(live.itemId) : null;
  const activity = item ? activityOf(actor, item) : null;
  if (!activity) return null;
  const states = slotStates(activity, live, { started: true, env });
  return { item, activity, cards: activityCards(actor, activity, { picks, states, actions, cardOf, why: whyLocked(activity, live, env) }) };
}

/** What a locked part waits on, in a few words: "if an enemy is in reach". */
export function whyLocked(activity, bundle, env = null) {
  const locked = (activity?.credits ?? []).find(credit => credit.cond && creditState(credit, bundle ?? activity, env) === "locked");
  if (!locked) return "";
  if (locked.cond.type === "reach") return L("ARCHUD.ActionHud.Bundle.IfReach");
  return locked.cond.text ?? "";
}

/** The composer's part of an activity: its cards and, once it is under way, what its footer offers. */
export function activityView(actor, item, activity, { picks = {}, started = false, bundle = null, actions = [], cardOf = null, env = null } = {}) {
  const mine = activityBundle(bundle, item);
  const running = Boolean(liveBundle(mine));
  const going = started || running;
  const states = slotStates(activity, going ? mine : null, { started: going, env });
  const cards = activityCards(actor, activity, { picks, states, actions, cardOf, why: whyLocked(activity, mine, env) });
  // the next part to use from the footer: a picked or single action that is still there
  const next = going ? cards.find(card => card.act === "use" && !card.used && !card.disabled) ?? null : null;
  return { cards, started: going, running, done: going && !cards.some(card => !card.used && !card.disabled && card.act !== "move"), next };
}

/* PF2e's own switch for an activity (Fracture Mountains' roll option, which adds its damage to the Strike) */

/** Every roll-option toggle the creature has. */
export const rollToggles = actor => Object.values(actor?.synthetics?.toggles ?? {}).flatMap(domain => Object.values(domain ?? {})).filter(Boolean);
const itemSlug = item => String(item?.slug || item?.system?.slug || String(item?.name ?? "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));

/** The activity a toggle belongs to, when switching it on is using that activity: the toggle is the item's own option,
 * and the activity holds a Strike. */
export function toggleActivity(actor, toggle) {
  const item = toggle?.itemId ? actor?.items?.get?.(toggle.itemId) : null;
  if (!item || !["action", "feat"].includes(item.type) || toggle.option !== itemSlug(item)) return null;
  const activity = activityOf(actor, item);
  return activity?.credits?.some(credit => credit.kinds.includes("strike")) ? item : null;
}

/** The toggle an activity switches on for its Strike, if it has one. */
export function activityToggle(actor, item) {
  return item ? rollToggles(actor).find(toggle => toggle.itemId === item.id && toggleActivity(actor, toggle) === item) ?? null : null;
}

/** Whether a Strike is one the activity's Strike can be (a toggle for another weapon's Strike stays off its composer). */
export function activityStrikeFits(actor, item, action) {
  const strikes = (activityOf(actor, item)?.credits ?? []).filter(credit => credit.kinds.includes("strike"));
  return strikes.some(credit => slotFits({ kinds: ["strike"], only: String(credit.only ?? ""), ikon: String(credit.ikon ?? "") }, action));
}
