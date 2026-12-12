/**
 * Dying and wounded in combat. While dying, the hero panel shows dying and wounded as the sheet does (dying's last
 * circle is death; wounded filled to its value, open to its maximum), Heroic Recovery first and the recovery check
 * after it. rolls the check (actor.rollRecovery, a flat check against DC 10 + dying) but leaves dying as it was; the
 * HUD sets it from the result: critical success −2, success −1, failure +1, critical failure +2. Losing dying this way
 * raises wounded by 1. Heroic Recovery (Player Core): at the start of your turn or when dying would increase, spend all
 * your Hero Points (at least 1) to lose dying and stabilize at 0 HP; wounded doesn't go up.
 */
import { MODULE_ID, number, setting } from "./constants.mjs";
import { attributesOf, heroPoints, hitPoints } from "./pf2e.mjs";
import { WINDOW_ID } from "./windows.mjs";

const whole = value => Math.max(0, Math.round(number(value)));
const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const D = key => `ARCHUD.ActionHud.Dying.${key}`;
const DEGREES = ["cf", "f", "s", "cs"];

/** Dying, its death value (less with doomed), the recovery DC and wounded, as PF2e prepares them; null when not dying. */
export function dyingState(actor) {
  const attributes = attributesOf(actor);
  const value = whole(attributes.dying?.value);
  if (!value) return null;
  const max = Math.max(1, whole(attributes.dying?.max) || 4);
  const woundedMax = attributes.wounded?.max === undefined ? Math.max(0, max - 1) : whole(attributes.wounded.max);
  return {
    value, max, dc: (attributes.dying?.recoveryDC === undefined ? 10 : whole(attributes.dying.recoveryDC)) + value,
    wounded: Math.min(whole(attributes.wounded?.value), woundedMax), woundedMax, doomed: whole(attributes.doomed?.value)
  };
}

/** What a recovery check of this degree (0 critical failure … 3 critical success) does. */
export function recoveryOutcome(state, degree) {
  const to = Math.min(state.max, Math.max(0, state.value + [2, 1, -1, -2][degree]));
  return { from: state.value, to, dead: to >= state.max, stable: to === 0, wounded: to === 0 ? Math.min(state.wounded + 1, state.woundedMax || state.wounded + 1) : state.wounded };
}

/** Sets dying from a recovery check: a new value, or none and wounded 1 higher. */
export async function applyRecovery(actor, outcome) {
  if (outcome.to === outcome.from) return;
  const dying = actor?.getCondition?.("dying");
  if (outcome.to > 0) {
    if (dying?.id && globalThis.game?.pf2e?.ConditionManager?.updateConditionValue) await game.pf2e.ConditionManager.updateConditionValue(dying.id, actor, outcome.to);
    else if (outcome.to > outcome.from) await actor.increaseCondition?.("dying", { value: outcome.to - outcome.from });
    else for (let step = outcome.from; step > outcome.to; step--) await actor.decreaseCondition?.("dying");
    return;
  }
  await actor.decreaseCondition?.("dying", { forceRemove: true });
  await actor.increaseCondition?.("wounded");
  await stayUnconscious(actor);
}

/** At 0 HP without dying you stay unconscious (Player Core): put it back if losing dying took it away. */
async function stayUnconscious(actor) {
  const hp = hitPoints(actor);
  if (hp.max > 0 && hp.value <= 0 && !actor?.hasCondition?.("unconscious")) await actor?.increaseCondition?.("unconscious");
}

/** Heroic Recovery: all the Hero Points for losing dying at 0 HP, wounded as it was. */
export async function heroicRecovery(actor) {
  const points = heroPoints(actor);
  if (!points?.value || !dyingState(actor)) return false;
  await actor.update?.({ "system.resources.heroPoints.value": 0 });
  await actor.decreaseCondition?.("dying", { forceRemove: true });
  await stayUnconscious(actor);
  const Message = globalThis.ChatMessage;
  if (Message?.create) {
    await Message.create({
      speaker: Message.getSpeaker?.({ actor }) ?? {},
      content: `<p><strong>${L(D("Heroic"))}</strong></p><p>${F(D("HeroicChat"), { name: actor.name, count: points.value })}</p>`
    });
  }
  return true;
}

/** Which turn of which encounter it is: a recovery check's result shows for the rest of the turn it was rolled in. */
export function turnKey(combat = globalThis.game?.combat) {
  return combat ? `${combat.id}:${number(combat.round)}:${number(combat.turn)}` : "";
}

/** The recovery check's result kept for the hero panel: shown this turn, while dying is still what the check left. */
export function recoveryRecord(actor, degree, total, state, outcome) {
  return { actorId: actor.id, key: turnKey(), degree, total: whole(total), dc: state.dc, from: outcome.from, to: outcome.to };
}

/**
 * The hero panel's dying block, or null. `turn` is the HUD's turn context: in a started encounter the check is rolled at the
 * start of your own turn, so the button waits for it.
 */
export function dyingContext(actor, { recovery = null, turn = null } = {}) {
  const state = dyingState(actor);
  if (!state) return null;
  const result = recovery && recovery.actorId === actor.id && recovery.key === turnKey() && recovery.to === state.value ? recovery : null;
  // dying raised by damage this turn (taken at 0 HP, or the knockout itself): Heroic Recovery answers it, even at death
  const rise = actor?.getFlag?.(MODULE_ID, "dyingRise");
  const risen = Boolean(rise && rise.key === turnKey() && rise.to === state.value && rise.to > rise.from);
  const dead = state.value >= state.max;
  const hero = heroPoints(actor);
  const unconscious = Boolean(actor?.hasCondition?.("unconscious"));
  const waiting = Boolean(turn?.inCombat && !turn.yours && globalThis.game?.combat?.started);
  const degree = result ? DEGREES[result.degree] : "";
  return {
    value: state.value, max: state.max, dc: state.dc, dead,
    pips: Array.from({ length: state.max }, (_, index) => ({ on: index < state.value, was: Boolean(result && index >= state.value && index < result.from), death: index === state.max - 1 })),
    wounded: Array.from({ length: state.woundedMax }, (_, index) => ({ on: index < state.wounded })),
    dyingTip: state.doomed ? F(D("DyingDoomedTip"), { value: state.value, max: state.max, doomed: state.doomed }) : F(D("DyingTip"), { value: state.value, max: state.max }),
    woundedTip: F(D("WoundedTip"), { value: state.wounded, max: state.woundedMax }),
    note: dead ? F(D("NoteDead"), { value: state.value }) : F(D(unconscious ? "NoteUnconscious" : "Note"), { value: state.value }),
    // Heroic Recovery: at the start of the turn, before the check, or right after a check that raised dying (and one that would
    // kill); not after a check that lowered it, and not for a death set by hand.
    heroic: hero?.value && (result ? result.to > result.from : !dead || risen) ? { points: hero.value, tip: F(D("HeroicTip"), { count: hero.value }) } : null,
    recover: dead || result ? null : { dc: state.dc, disabled: waiting, tip: waiting ? L(D("RecoverWait")) : F(D("RecoverTip"), { dc: state.dc, value: state.value }) },
    result: result ? {
      degree: L(`ARCHUD.ActionHud.PF2e.Result.Save.${degree}`), tone: result.degree >= 2 ? "good" : "bad", total: result.total, dc: result.dc,
      from: result.from, to: result.to, change: dead ? F(D("ChangeDead"), { from: result.from }) : F(D("Change"), { from: result.from, to: result.to })
    } : null
  };
}

/*
 * --------- applied by itself ---------- PF2e leaves all of this to the table. Player Core, Knocked Out and Dying: -
 * reduced to 0 HP: unconscious, and dying 1 (2 if by a critical hit or your own critical failure), plus your wounded
 * value; nonlethal damage knocks you out without dying; death effects and massive damage kill outright (PF2e's own
 * message); - damage while dying raises it by 1 (2 on a critical); - healed to 1 HP or more: dying and unconscious end,
 * and losing dying raises wounded by 1. The client that changed the HP applies it (it has the rights to); the GM can
 * turn it off (world setting autoDying).
 */

const pending = new Map();   // actor uuid → what the damage being applied was (from the applyDamage wrapper)
const automatic = () => Boolean(setting("autoDying", true));
const dyingRules = actor => actor?.type === "character" && automatic();
const realActor = actor => (actor?.uuid && globalThis.fromUuidSync?.(actor.uuid)) || actor;

/** A save this creature critically failed against this item in the last ten minutes (a basic save's Double). */
function critFailedSave(actor, item) {
  if (!item?.uuid) return false;
  const now = Date.now();
  const messages = [...(globalThis.game?.messages?.contents ?? globalThis.game?.messages ?? [])].slice(-40).reverse();
  return messages.some(message => {
    const context = message?.flags?.pf2e?.context;
    return context?.type === "saving-throw" && context.outcome === "criticalFailure"
      && (message.speaker?.actor === actor.id || message.actor?.id === actor.id)
      && message.flags.pf2e.origin?.uuid === item.uuid && now - number(message.timestamp) < 600000;
  });
}

/** What applyDamage is about to apply: damage or healing, by a critical, nonlethal, a death effect. */
export function damageInfo(actor, { damage, item = null, rollOptions = new Set(), outcome = null } = {}) {
  const total = typeof damage === "number" ? damage : number(damage?.total);
  const options = rollOptions instanceof Set ? rollOptions : new Set(rollOptions ?? []);
  const traits = item?.system?.traits?.value ?? [];
  return {
    damage: total > 0,
    crit: outcome === "criticalSuccess" || damage?.options?.degreeOfSuccess === 3 || critFailedSave(actor, item),
    nonlethal: options.has("item:trait:nonlethal") || traits.includes("nonlethal"),
    death: options.has("item:trait:death") || traits.includes("death")
  };
}

async function setDying(actor, value) {
  const dying = actor.getCondition?.("dying");
  if (dying?.id && globalThis.game?.pf2e?.ConditionManager?.updateConditionValue) await game.pf2e.ConditionManager.updateConditionValue(dying.id, actor, value);
  else if (dying) await actor.increaseCondition?.("dying", { value: value - number(dying.value) });
  else await actor.increaseCondition?.("dying", { value });
}

async function noteRise(actor, from, to) {
  await actor.setFlag?.(MODULE_ID, "dyingRise", { from, to, key: turnKey() });
}

/** Down to 0 HP: unconscious, and dying 1 or 2 plus wounded (dying + 1 or 2 if it was somehow already there). */
export async function knockedOut(actor, info = {}) {
  if (info.death) return;
  if (!info.nonlethal) {
    const state = dyingState(actor);
    const step = info.crit ? 2 : 1;
    const from = state?.value ?? 0;
    const max = state?.max ?? Math.max(1, whole(attributesOf(actor).dying?.max) || 4);
    const to = Math.min(max, state ? from + step : step + whole(attributesOf(actor).wounded?.value));
    await setDying(actor, to);
    await noteRise(actor, from, to);
  }
  if (!actor.hasCondition?.("unconscious")) await actor.increaseCondition?.("unconscious");
}

/** Damage at 0 HP while dying: dying + 1, or + 2 on a critical (to death at its maximum). */
export async function hitWhileDying(actor, info = {}) {
  const state = dyingState(actor);
  if (!state || !info.damage || info.nonlethal) return;
  const to = Math.min(state.max, state.value + (info.crit ? 2 : 1));
  if (to === state.value) return;
  await setDying(actor, to);
  await noteRise(actor, state.value, to);
}

/** Back above 0 HP: dying ends (wounded + 1) and they wake up. */
export async function revived(actor) {
  if (dyingState(actor)) {
    await actor.decreaseCondition?.("dying", { forceRemove: true });
    await actor.increaseCondition?.("wounded");
  }
  if (actor.hasCondition?.("unconscious")) await actor.decreaseCondition?.("unconscious", { forceRemove: true });
  if (actor.getFlag?.(MODULE_ID, "dyingRise")) await actor.unsetFlag?.(MODULE_ID, "dyingRise");
}

/** The hit that dropped them was undone (PF2e's undoDamage): dying and unconscious go, and wounded stays as it was. */
export async function knockoutUndone(actor) {
  if (dyingState(actor)) await actor.decreaseCondition?.("dying", { forceRemove: true });
  if (actor.hasCondition?.("unconscious")) await actor.decreaseCondition?.("unconscious", { forceRemove: true });
  if (actor.getFlag?.(MODULE_ID, "dyingRise")) await actor.unsetFlag?.(MODULE_ID, "dyingRise");
}

/** HP before an update, kept in the update's options (only the client making the change acts on it). */
function onPreUpdate(actor, changes, options, userId) {
  if (userId !== globalThis.game?.user?.id || !dyingRules(actor)) return;
  if (globalThis.foundry?.utils?.getProperty?.(changes, "system.attributes.hp.value") === undefined && changes?.system?.attributes?.hp?.value === undefined) return;
  options.archudHp = hitPoints(actor).value;
  // Foundry sends these options to every window; the same user's other windows leave it to this one.
  options.archudWindow = WINDOW_ID;
}

async function onUpdate(actor, changes, options, userId) {
  if (userId !== globalThis.game?.user?.id || !dyingRules(actor) || options?.archudHp === undefined) return;
  if (options.archudWindow && options.archudWindow !== WINDOW_ID) return;
  const before = number(options.archudHp);
  const hp = hitPoints(actor);
  if (!hp.max) return;
  if (before > 0 && hp.value <= 0) {
    const info = pending.get(actor.uuid) ?? {};
    // massive damage (twice your maximum HP) kills outright: PF2e says so in its message
    if (number(options.damageTaken) >= hp.max * 2) return;
    await knockedOut(actor, info);
  } else if (before <= 0 && hp.value > 0) await (options.damageUndo ? knockoutUndone(actor) : revived(actor));
}

/** Wraps PF2e's applyDamage to know what the damage was, and to catch damage at 0 HP (which changes no HP). */
export function wrapApplyDamage(base = globalThis.CONFIG?.PF2E?.Actor?.documentClasses?.character) {
  let proto = base?.prototype;
  while (proto && !Object.prototype.hasOwnProperty.call(proto, "applyDamage")) proto = Object.getPrototypeOf(proto);
  if (!proto || proto.applyDamage?.archudDying) return false;
  const original = proto.applyDamage;
  const wrapped = async function (params = {}) {
    if (!dyingRules(this)) return original.call(this, params);
    const info = damageInfo(this, params);
    const hp = hitPoints(this);
    const downAlready = hp.max > 0 && hp.value <= 0 && Boolean(dyingState(this));
    pending.set(this.uuid, info);
    let out;
    try {
      out = await original.call(this, params);
    } finally {
      pending.delete(this.uuid);
    }
    if (downAlready) await hitWhileDying(realActor(this), info);
    return out;
  };
  wrapped.archudDying = true;
  proto.applyDamage = wrapped;
  return true;
}

export function registerDyingAutomation() {
  Hooks.on("preUpdateActor", onPreUpdate);
  Hooks.on("updateActor", (...args) => { onUpdate(...args).catch(error => console.error(`${MODULE_ID} | dying`, error)); });
  Hooks.once("setup", () => wrapApplyDamage());
}
