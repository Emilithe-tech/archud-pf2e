/**
 * What players learn about the creatures they target, under the GM's reveal mode:
 *
 *  - Always hidden:       name (if PF2e shows it), portrait, conditions and an optional health band.
 *  - Always shown:        every fact.
 *  - Recall Knowledge:    successful Recall Knowledge checks reveal facts in the GM's order.
 *  - GM toggle:           the GM reveals facts by hand from the HUD.
 *  - Mechanic auto reveal: facts the dice expose (AC after an attack, a save after the creature rolls it,
 *                          a weakness/resistance/immunity once damage triggers it).
 *
 * The GM can also hand out facts by hand in the Recall Knowledge and mechanic modes.
 * Knowledge is stored per party and per creature (all tokens of one world actor share it).
 */
import {
  DEFAULT_HEALTH_BANDS, DEFAULT_RECALL_ORDER, GRANTABLE_MODES, HEALTH_INDICATION, INTEL_FACTS, INTEL_FACT_IDS, IWR_KEYS, MODULE_ID,
  REVEAL_MODES, REVEAL_MODE_LABELS, SAVE_KEYS, clamp, number, setting
} from "./constants.mjs";
import {
  activeConditions, actorLevel, armorClass, hitPoints, immunitiesWeaknessesResistances, partyFor, playersCanSeeName, saveModifier
} from "./pf2e.mjs";

const STORE = "intel";

export function revealMode() {
  const mode = setting("revealMode", REVEAL_MODES.RECALL);
  return Object.values(REVEAL_MODES).includes(mode) ? mode : REVEAL_MODES.RECALL;
}

/** Lowercase dashed key with any trailing value removed ("Fire 5" → "fire"). */
export function iwrSlug(value) {
  return String(value ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/-\d+$/, "");
}

export function recallOrder(raw = setting("recallOrder", DEFAULT_RECALL_ORDER)) {
  const chosen = String(raw ?? "").split(/[\s,]+/).map(entry => entry.trim().toLowerCase()).filter(entry => INTEL_FACT_IDS.includes(entry));
  return [...new Set([...chosen, ...INTEL_FACT_IDS])];
}

export function healthBands() {
  const configured = setting("healthBands", null);
  const source = Array.isArray(configured) && configured.length ? configured : DEFAULT_HEALTH_BANDS;
  return source
    .map(entry => ({ id: String(entry.id ?? ""), label: String(entry.label ?? entry.id ?? ""), min: clamp(entry.min, 0, 100) }))
    .filter(entry => entry.id && entry.label)
    .sort((left, right) => right.min - left.min);
}

export function healthPercent(pool) {
  const max = Math.max(0, number(pool?.max));
  return max ? clamp(Math.round(number(pool?.value) / max * 100), 0, 100) : 0;
}

export function qualitativeHealth(pool, bands = healthBands()) {
  const percent = healthPercent(pool);
  const band = percent <= 0 ? bands.at(-1) : bands.find(entry => percent >= entry.min && entry.min > 0) ?? bands.at(-2) ?? bands.at(-1);
  return { id: band?.id ?? "", label: band?.label ?? "", percent, bar: percent <= 0 ? 0 : Math.max(6, band?.min ?? 0) };
}

export function creatureKey(actor) {
  return String(actor?.id ?? actor?.uuid ?? "unknown").replace(/[^A-Za-z0-9_-]/g, "_");
}

export function partyKey(viewerActor = null) {
  const party = (viewerActor ? partyFor(viewerActor) : null) ?? globalThis.game?.actors?.party ?? null;
  return String(party?.id ?? "party").replace(/[^A-Za-z0-9_-]/g, "_");
}

function readStore() {
  const store = setting(STORE, {});
  return store && typeof store === "object" ? store : {};
}

export function knownFacts(party, creature) {
  const facts = readStore()?.[party]?.[creature]?.facts;
  return Array.isArray(facts) ? facts.map(String) : [];
}

/** Allies, player-owned creatures and party members are never hidden from the party. */
export function isAlly(actor, viewer = globalThis.game?.user) {
  if (!actor) return false;
  if (actor.alliance === "party" || actor.hasPlayerOwner) return true;
  // GMs pass every permission test, so only a player's own observer access counts here.
  return Boolean(viewer && !viewer.isGM && actor.testUserPermission?.(viewer, "OBSERVER"));
}

/** What players see of a creature's health (Health indication); an old world's health band switch decides where it starts. */
export function healthIndication() {
  const value = String(setting("healthIndication", "") || "");
  if (Object.values(HEALTH_INDICATION).includes(value)) return value;
  return setting("showHealthBand", true) === false ? HEALTH_INDICATION.HIDDEN : HEALTH_INDICATION.INTEL;
}

/** The next facts Recall Knowledge reveals. Hit Points is skipped unless Health indication is Reveal with intel (revealing it changes
 *  nothing otherwise). */
export function nextRecallFacts(known = [], count = 1, order = recallOrder()) {
  const have = new Set(known);
  const hpCounts = healthIndication() === HEALTH_INDICATION.INTEL;
  return order.filter(fact => !have.has(fact) && (fact !== "hp" || hpCounts)).slice(0, Math.max(0, count));
}

export function canWriteIntel(user = globalThis.game?.user) {
  return Boolean(user?.isGM);
}

/** Add facts to what a party knows about a creature. GM only (the store is a world setting). */
export async function revealFacts(targetActor, facts = [], { party = partyKey(null) } = {}) {
  if (!canWriteIntel() || !targetActor) return [];
  const store = globalThis.foundry?.utils?.deepClone?.(readStore()) ?? structuredClone(readStore());
  const creature = creatureKey(targetActor);
  const entry = store[party]?.[creature] ?? { name: targetActor.name, facts: [] };
  const before = new Set(entry.facts ?? []);
  const added = [...new Set(facts.map(String).filter(Boolean))].filter(fact => !before.has(fact));
  if (!added.length) return [];
  store[party] ??= {};
  store[party][creature] = { name: targetActor.name, facts: [...before, ...added], updated: Date.now() };
  await globalThis.game.settings.set(MODULE_ID, STORE, store);
  return added;
}

export async function concealFacts(targetActor, facts = [], { party = partyKey(null) } = {}) {
  if (!canWriteIntel() || !targetActor) return [];
  const store = globalThis.foundry?.utils?.deepClone?.(readStore()) ?? structuredClone(readStore());
  const creature = creatureKey(targetActor);
  const entry = store[party]?.[creature];
  if (!entry) return [];
  const drop = new Set(facts.map(String));
  // Hiding a whole category also hides the individual types learned from damage.
  const removed = (entry.facts ?? []).filter(fact => drop.has(fact) || drop.has(fact.split(":")[0]));
  entry.facts = (entry.facts ?? []).filter(fact => !removed.includes(fact));
  await globalThis.game.settings.set(MODULE_ID, STORE, store);
  return removed;
}

export async function toggleFact(targetActor, fact, options = {}) {
  const known = knownFacts(options.party ?? partyKey(null), creatureKey(targetActor));
  return known.includes(fact) ? concealFacts(targetActor, [fact], options) : revealFacts(targetActor, [fact], options);
}

export async function resetIntel(targetActor = null, { party = null } = {}) {
  if (!canWriteIntel()) return false;
  const store = globalThis.foundry?.utils?.deepClone?.(readStore()) ?? structuredClone(readStore());
  if (!targetActor && !party) {
    await globalThis.game.settings.set(MODULE_ID, STORE, {});
    return true;
  }
  for (const [key, creatures] of Object.entries(store)) {
    if (party && key !== party) continue;
    if (targetActor) delete creatures[creatureKey(targetActor)];
    else delete store[key];
  }
  await globalThis.game.settings.set(MODULE_ID, STORE, store);
  return true;
}

/** Every weakness, resistance and immunity the viewer knows, with its damage type (for the defenses grid). */
function knownIwrEntries(iwr, facts, everything) {
  return IWR_KEYS.flatMap(key => (iwr[key] ?? []).filter(entry => everything || facts.has(key)
    || [entry.applicationLabel, entry.typeLabel, entry.label, entry.type].some(label => facts.has(`${key}:${iwrSlug(label)}`)))
    .map(entry => ({ category: key, type: entry.type, label: entry.label, value: entry.value })));
}

function iwrView(iwr, facts, everything) {
  return Object.fromEntries(IWR_KEYS.map(key => {
    const entries = iwr[key] ?? [];
    if (everything || facts.has(key)) return [key, { known: true, complete: true, entries: entries.map(entry => entry.label) }];
    const learned = entries.filter(entry => [entry.applicationLabel, entry.typeLabel, entry.label, entry.type].some(label => facts.has(`${key}:${iwrSlug(label)}`)));
    return [key, { known: learned.length > 0, complete: false, entries: learned.map(entry => entry.label) }];
  }));
}

const EMPTY_TARGET = Object.freeze({ selected: false, name: "No target", resources: {}, conditions: [], saves: [], iwr: {}, intel: { known: 0, total: INTEL_FACTS.length } });

export function getTargetIntelPresentation(token, { viewerActor = null, user = globalThis.game?.user } = {}) {
  const actor = token?.actor ?? null;
  if (!actor) return { ...EMPTY_TARGET, mode: revealMode() };
  const mode = revealMode();
  const gm = Boolean(user?.isGM);
  const ally = isAlly(actor, user);
  const everything = gm || ally || mode === REVEAL_MODES.SHOWN;
  const party = gm ? partyKey(null) : partyKey(viewerActor);
  const stored = mode === REVEAL_MODES.HIDDEN && !gm ? [] : knownFacts(party, creatureKey(actor));
  const facts = new Set(everything ? INTEL_FACT_IDS : stored);
  const has = fact => everything || facts.has(fact);

  const hp = hitPoints(actor);
  const band = qualitativeHealth(hp);
  // Health indication: Always hidden, Always approximate (the band, even once Hit Points is revealed), Reveal with
  // intel (the band until Hit Points is revealed, then exact), Always visible. The GM, allies and Always shown see it
  // exact. With the band held back, it shows only once the party has learned something about the creature.
  const indication = healthIndication();
  const exact = everything || indication === HEALTH_INDICATION.VISIBLE || (indication === HEALTH_INDICATION.INTEL && facts.has("hp"));
  const studied = facts.size > 0 || setting("healthAfterKnowledge", false) !== true;
  const showBand = !exact && studied && (indication === HEALTH_INDICATION.APPROXIMATE || indication === HEALTH_INDICATION.INTEL);
  const health = exact
    ? { visible: true, exact: true, value: hp.value, max: hp.max, temp: hp.temp, percent: healthPercent(hp), state: band.label, stateId: band.id }
    : { visible: showBand, exact: false, state: band.label, stateId: band.id, percent: showBand ? band.bar : 0 };
  const allIwr = immunitiesWeaknessesResistances(actor);
  const iwr = iwrView(allIwr, new Set(stored), everything);
  const iwrEntries = knownIwrEntries(allIwr, new Set(stored), everything);
  const iwrComplete = Object.fromEntries(IWR_KEYS.map(key => [key, everything || new Set(stored).has(key)]));
  // For the GM, count what the party has learned rather than what the GM can see.
  const partyView = gm && !ally ? (mode === REVEAL_MODES.SHOWN ? new Set(INTEL_FACT_IDS) : mode === REVEAL_MODES.HIDDEN ? new Set() : new Set(stored)) : null;
  const partyIwr = partyView ? iwrView(immunitiesWeaknessesResistances(actor), partyView, mode === REVEAL_MODES.SHOWN) : iwr;
  const counted = fact => partyView ? partyView.has(fact) || (IWR_KEYS.includes(fact) && partyIwr[fact]?.known) : has(fact) || (IWR_KEYS.includes(fact) && iwr[fact]?.known);
  const knownCount = INTEL_FACT_IDS.filter(counted).length;
  const grantable = gm && !ally && GRANTABLE_MODES.includes(mode);
  const canSeeName = gm || ally || playersCanSeeName(token);

  return {
    selected: true,
    actor,
    token,
    mode,
    modeLabel: REVEAL_MODE_LABELS[mode],
    ally,
    name: canSeeName ? actor.name : globalThis.game?.i18n?.localize?.("ARCHUD.ActionHud.TargetPanel.UnknownName") ?? "Unknown Creature",
    img: actor.img,
    level: has("level") ? actorLevel(actor) : null,
    health,
    ac: has("ac") ? armorClass(actor) : null,
    saves: SAVE_KEYS.map(key => ({ key, label: key[0].toUpperCase() + key.slice(1), value: has(key) ? saveModifier(actor, key) : null, known: has(key) })),
    iwr,
    iwrEntries,
    iwrComplete,
    iwrRows: IWR_KEYS.map(key => ({ key, label: key[0].toUpperCase() + key.slice(1), ...iwr[key], text: iwr[key].known ? (iwr[key].entries.length ? iwr[key].entries.join(", ") : "None") : "?" })),
    conditions: activeConditions(actor),
    intel: { known: knownCount, total: INTEL_FACTS.length, everything, label: gm && !ally ? "Party knows" : "Intel" },
    grantable,
    facts: grantable ? INTEL_FACTS.map(fact => ({ ...fact, known: partyView.has(fact.id) || (IWR_KEYS.includes(fact.id) && partyIwr[fact.id]?.known ? "partial" : false) })) : [],
    canRecall: !gm && !ally && mode === REVEAL_MODES.RECALL && actor.type === "npc"
  };
}
