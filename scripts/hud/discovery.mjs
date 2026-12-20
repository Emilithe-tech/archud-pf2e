/**
 * Discovers everything an actor can do from the HUD and normalizes it into one
 * action shape: strikes, action and feat items, PF2e system actions, spells,
 * consumables and hotbar macros.
 */
import { HUD_DOMAINS, TRACKED_MOVEMENT_ACTIONS, actionGlyph, number, setting } from "./constants.mjs";
import { pf2eActions, strikesOf } from "./pf2e.mjs";
import { changedCost } from "./custom-actions.mjs";
import { spellCost } from "./spells.mjs";

const list = value => Array.isArray(value) ? value : value && typeof value[Symbol.iterator] === "function" ? [...value] : [];
const providers = new Map();

/** Other modules can add HUD actions: registerHudActionProvider("my-module", actor => [...]). */
export function registerHudActionProvider(id, provider) {
  if (!id || typeof provider !== "function") throw new TypeError("HUD action providers need an id and a function.");
  providers.set(String(id), provider);
  return () => providers.delete(String(id));
}

function localizeName(name) {
  const text = String(name ?? "");
  return globalThis.game?.i18n?.localize?.(text) ?? text;
}

function traitSlugs(traits) {
  return [...new Set(list(traits).map(trait => typeof trait === "string" ? trait : trait?.name ?? trait?.slug ?? trait?.value).filter(Boolean).map(String))];
}

/** Turn a PF2e glyph or action cost into the HUD's cost shape. */
export function normalizeCost(source) {
  if (source === null || source === undefined || source === "") return { type: "passive", actions: 0 };
  if (typeof source === "object") {
    const type = String(source.type ?? "action");
    if (type === "action") return { type, actions: Math.max(0, number(source.value ?? source.actions, 1)) };
    if (type === "reaction") return { type, actions: 0, reactions: 1 };
    return { type, actions: 0 };
  }
  const raw = String(source).trim().toLowerCase();
  if (/^[1-3]$/.test(raw)) return { type: "action", actions: Number(raw) };
  // PF2e's glyph letters: a Strike's glyph is "A" (one action), "D" two, "T" three.
  if (/^[adt]$/.test(raw)) return { type: "action", actions: { a: 1, d: 2, t: 3 }[raw] };
  if (raw === "r" || raw === "reaction") return { type: "reaction", actions: 0, reactions: 1 };
  if (raw === "f" || raw === "free" || raw === "0") return { type: "free", actions: 0 };
  return spellCost(raw);
}

const COST_ICONS = Object.freeze({ 1: "OneAction", 2: "TwoActions", 3: "ThreeActions", reaction: "Reaction", free: "FreeAction" });

/** PF2e's stock action-cost artwork, used when a system action has no image of its own. */
export function costIcon(cost) {
  const key = cost?.type === "action" ? cost.actions : cost?.type;
  return `systems/pf2e/icons/actions/${COST_ICONS[key] ?? "Passive"}.webp`;
}

function baseAction(fields) {
  const cost = fields.cost ?? { type: "action", actions: 1 };
  const traits = traitSlugs(fields.traits);
  return {
    id: "",
    kind: "action",
    domain: "actions",
    name: "Unnamed Action",
    img: "icons/svg/light.svg",
    summary: "",
    configurable: false,
    disabled: false,
    disabledReason: "",
    attack: traits.includes("attack"),
    actorUuid: "",
    ...fields,
    traits,
    cost,
    glyph: fields.glyph ?? actionGlyph(cost),
    tags: [...new Set([...traits, ...(fields.tags ?? [])].filter(Boolean).map(String))]
  };
}

function strikeActions(actor) {
  return strikesOf(actor).flatMap((strike, index) => {
    if (strike.visible === false || !strike.item) return [];
    const area = ["area-fire", "auto-fire"].includes(strike.type);
    const ammo = strike.ammunition;
    const hasOptions = Boolean(strike.altUsages?.length || strike.versatileOptions?.length || (ammo?.compatible?.length ?? 0) > 1 || strike.auxiliaryActions?.length);
    return [baseAction({
      id: `strike:${strike.item.id}:${strike.slug}`,
      kind: "strike",
      domain: "strikes",
      name: strike.label ?? strike.item.name,
      img: strike.item.img,
      itemId: strike.item.id,
      strikeIndex: index,
      strikeSlug: strike.slug,
      strikeType: strike.type ?? "strike",
      melee: strike.item?.isRanged ? false : strike.item?.isMelee === false ? false : true,
      cost: normalizeCost(strike.glyph || 1),
      traits: [...list(strike.traits), ...list(strike.weaponTraits)],
      attack: !area,
      configurable: true,
      hasOptions,
      auxCount: list(strike.auxiliaryActions).length,
      ready: strike.ready !== false,
      canAttack: strike.canAttack !== false,
      disabled: strike.canAttack === false && !strike.auxiliaryActions?.length,
      disabledReason: strike.ready === false ? "Not wielded" : strike.canAttack === false ? "Can't attack with this right now" : "",
      category: strike.item.system?.category ?? "",
      weaponGroup: strike.item.system?.group ?? "",
      // PF2e's other tags: an exemplar's ikon ("physical-ikon:titans-breaker")
      tags: list(strike.item.system?.traits?.otherTags),
      summary: String(strike.description ?? "")
    })];
  });
}

function itemActions(actor) {
  const items = [...list(actor?.itemTypes?.action), ...list(actor?.itemTypes?.feat)];
  return items.flatMap(item => {
    const cost = item.actionCost ?? null;
    if (!cost) return [];
    const frequency = item.frequency ?? item.system?.frequency ?? null;
    const exhausted = frequency && number(frequency.max) > 0 && number(frequency.value) <= 0;
    return [baseAction({
      id: `item:${item.id}`,
      kind: "item-action",
      domain: "actions",
      name: item.name,
      img: item.img,
      itemId: item.id,
      itemUuid: item.uuid,
      slug: String(item.slug ?? item.system?.slug ?? ""),
      // the GM's change to its cost (custom-actions.mjs), else PF2e's
      cost: changedCost(actor, item) ?? normalizeCost(cost),
      baseCost: normalizeCost(cost),
      traits: list(item.system?.traits?.value),
      category: item.system?.category ?? item.type,
      frequency: frequency ? { value: number(frequency.value), max: number(frequency.max), per: String(frequency.per ?? "") } : null,
      disabled: Boolean(exhausted),
      disabledReason: exhausted ? `No uses left (${frequency.per})` : "",
      selfEffect: Boolean(item.system?.selfEffect),
      summary: ""
    })];
  });
}

function statisticsFor(action) {
  const raw = action?.statistic;
  return [...new Set((Array.isArray(raw) ? raw : raw ? [raw] : []).map(String))];
}

function systemActions(actor) {
  const actions = pf2eActions();
  if (!actions) return [];
  const trackMovement = setting("trackMovement", true);
  return list(actions.values?.() ?? actions).flatMap(action => {
    if (!action?.slug || action.cost === undefined || action.cost === null) return [];
    if (!["basic", "skill", "specialty-basic"].includes(action.section ?? "")) return [];
    if (trackMovement && TRACKED_MOVEMENT_ACTIONS.includes(action.slug)) return [];
    const statistics = statisticsFor(action);
    const variants = list(action.variants?.values?.() ?? action.variants).map(variant => ({ slug: variant.slug, name: localizeName(variant.name ?? variant.slug), cost: variant.cost ?? action.cost }));
    const skillLike = action.section === "skill";
    return [baseAction({
      id: `pf2e:${action.slug}`,
      kind: "system-action",
      domain: skillLike ? "skills" : "actions",
      name: localizeName(action.name),
      img: action.img ?? costIcon(normalizeCost(action.cost)),
      actionSlug: action.slug,
      cost: changedCost(actor, { actionSlug: action.slug }) ?? normalizeCost(action.cost),
      baseCost: normalizeCost(action.cost),
      traits: list(action.traits),
      statistics,
      variants,
      section: action.section,
      configurable: statistics.length > 1 || variants.length > 1 || action.slug === "recall-knowledge",
      summary: ""
    })];
  });
}

/**
 * A signature spell's cards, one per rank it can be cast at (with the player's Signature spells at every rank on): each
 * casts at its own rank. Other spells keep one card.
 */
function spellRecords(record, everyRank = Boolean(setting("signatureRanks", false))) {
  if (!everyRank || record.isCantrip || !record.options.some(option => option.signature)) return [record];
  const base = Math.max(1, number(record.spell?.rank, 1));
  const ranks = [...new Set(record.options.map(option => option.rank))].sort((a, b) => a - b);
  return ranks.map(rank => ({
    ...record,
    id: rank === base ? record.id : `${record.id}@${rank}`,
    rank,
    options: record.options.filter(option => option.rank === rank).map((option, index) => ({ ...option, index }))
  }));
}

function spellActions(spellData = []) {
  return spellData.flatMap(entry => spellRecords(entry)).map(record => {
    const spell = record.spell;
    const cost = spellCost(spell?.system?.time?.value);
    const usable = record.options.filter(option => option.usable);
    const rank = record.rank ?? Math.max(1, number(spell.rank, 1));
    return baseAction({
      id: record.id,
      kind: "spell",
      domain: "spells",
      name: spell.name,
      img: spell.img,
      itemId: spell.id,
      spellId: spell.id,
      entryId: record.entryId,
      entryName: record.entryName,
      cost,
      glyph: cost.variable ? actionGlyph(cost.label) : actionGlyph(cost),
      castTime: cost.label,
      traits: [...list(spell.system?.traits?.value)],
      attack: Boolean(spell.isAttack),
      rank,
      isCantrip: record.isCantrip,
      isFocus: record.isFocus,
      castOptions: record.options,
      configurable: record.options.length > 1 || Boolean(cost.variable),
      disabled: usable.length === 0,
      disabledReason: usable.length ? "" : record.isFocus ? "No Focus Points" : "No slots or uses left",
      category: record.category,
      tags: [record.entryName, record.tradition, record.isCantrip ? "cantrip" : `rank ${rank}`].filter(Boolean)
    });
  });
}

function consumableActions(actor) {
  return list(actor?.itemTypes?.consumable).flatMap(item => {
    if (item.category === "ammo" || item.system?.category === "ammo") return [];
    const uses = item.uses ?? item.system?.uses ?? null;
    const quantity = number(item.quantity ?? item.system?.quantity, 1);
    const empty = quantity <= 0 || (uses && number(uses.max) > 0 && number(uses.value) <= 0);
    return [baseAction({
      id: `consumable:${item.id}`,
      kind: "consumable",
      domain: "items",
      name: item.name,
      img: item.img,
      itemId: item.id,
      cost: { type: "action", actions: 1 },
      traits: list(item.system?.traits?.value),
      category: item.category ?? item.system?.category ?? "consumable",
      quantity,
      disabled: empty,
      disabledReason: empty ? "None left" : "",
      tags: [item.category ?? ""]
    })];
  });
}

export function macroActions(user = globalThis.game?.user) {
  const hotbar = user?.hotbar ?? {};
  return Object.entries(hotbar).sort(([left], [right]) => Number(left) - Number(right)).flatMap(([slot, macroId]) => {
    const macro = globalThis.game?.macros?.get?.(macroId);
    return macro ? [baseAction({ id: `macro:${macro.id}`, kind: "macro", domain: "macros", name: macro.name, img: macro.img, macroId: macro.id, slot: Number(slot) || 0, cost: { type: "free", actions: 0 }, glyph: "" })] : [];
  });
}

export function discoverHudActions(actor, { user = globalThis.game?.user, spellData = [], includeMacros = true, context = {} } = {}) {
  if (!actor) return [];
  const supplied = [...providers].flatMap(([id, provider]) => {
    try {
      return list(provider(actor, context)).map(action => baseAction({ ...action, provider: id }));
    } catch (error) {
      console.error(`archud-pf2e | Action provider ${id} failed`, error);
      return [];
    }
  });
  const all = [
    ...strikeActions(actor),
    ...itemActions(actor),
    ...systemActions(actor),
    ...spellActions(spellData),
    ...consumableActions(actor),
    ...supplied,
    ...(includeMacros ? macroActions(user) : [])
  ];
  const deduped = new Map(all.filter(action => action.id).map(action => [action.id, action]));
  return [...deduped.values()];
}

export function availableDomains(actions, companions = []) {
  return HUD_DOMAINS.filter(domain => domain === "companions" ? companions.length > 0 : actions.some(action => action.domain === domain));
}

export function searchHudActions(actions, { domain = "", query = "", traits = [] } = {}) {
  const needle = String(query).trim().toLowerCase();
  return actions
    .filter(action => !domain || action.domain === domain)
    .filter(action => !traits?.length || traits.every(trait => action.traits.includes(trait)))
    .filter(action => !needle || [action.name, action.category, action.domain, action.summary, ...action.tags].join(" ").toLowerCase().includes(needle));
}
