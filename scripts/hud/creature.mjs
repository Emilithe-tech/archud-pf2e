/**
 * The GM's creature panel: the rail's first tab is "All" instead of Favorites for a creature, and the middle column
 * opens to a panel with the creature's name and traits on top, a category index on the left (All · Strikes · Actions ·
 * Reactions · Passives · Active Conditions | Intel · Notes | Stats · Defenses · Inventory), a list on the right and a
 * footer with the turn (Actions remaining · Attack · MAP · Conditions) and one split button. Rows are picks, not
 * buttons: pick a row, then roll it from the footer. Nothing picked, and the button suggests the Strike that should do
 * the most damage against the target. Recharges: PF2e's bestiaries write "can't use X again for 1d4 rounds" as a tagged
 * inline roll, [[/gmr 1d4 #Recharge Poison Breath]] (Monster Core: 95 of 96 such abilities). The roll's chat message
 * names the ability; the HUD stores the round it's back in an actor flag and counts down. Limited uses ("1/day") are
 * PF2e's own data (system.frequency).
 */
import { MODULE_ID, SAVE_KEYS, number } from "./constants.mjs";
import { liveBundle } from "./bundles.mjs";
import { dropEntry } from "./damage-relay.mjs";
import { mapIndex } from "./economy.mjs";
import {
  activeConditions, actorLevel, armorClass, hitPoints, immunitiesWeaknessesResistances, perceptionModifier, saveModifier, strikesOf
} from "./pf2e.mjs";
import { creatureKey, factText, falseHitPoints, knownFacts, knownLies, partyKey, revealMode } from "./target-intel.mjs";

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const F = (key, data) => globalThis.game?.i18n?.format?.(key, data) ?? key;
const C = key => `ARCHUD.ActionHud.Creature.${key}`;
const signed = value => (number(value) >= 0 ? `+${number(value)}` : `−${Math.abs(number(value))}`);
const list = value => Array.isArray(value) ? value : value ? [...(value.contents ?? value)] : [];
const title = text => String(text ?? "").replace(/(^|[\s(/-])(\p{Ll})/gu, (_, lead, ch) => lead + ch.toUpperCase());

export const CREATURE_CATS = Object.freeze([
  { id: "all", icon: "fa-solid fa-layer-group" },
  { id: "strikes", icon: "fa-solid fa-hand-fist" },
  { id: "actions", icon: "fa-solid fa-bolt" },
  { id: "reactions", icon: "fa-solid fa-rotate-left" },
  { id: "passives", icon: "fa-solid fa-infinity" },
  { id: "conditions", icon: "fa-solid fa-hourglass-half" },
  "hr",
  { id: "intel", icon: "fa-solid fa-brain" },
  { id: "notes", icon: "fa-solid fa-note-sticky" },
  "hr",
  { id: "stats", icon: "fa-solid fa-chart-simple" },
  { id: "defenses", icon: "fa-solid fa-shield-halved" },
  { id: "inventory", icon: "fa-solid fa-box-open" }
]);
const CAT_IDS = CREATURE_CATS.filter(cat => cat !== "hr").map(cat => cat.id);
const ROW_CATS = ["strikes", "actions", "reactions", "passives"];

/** The creature panel is for creatures (NPCs); characters keep the card grid and Favorites. */
export const isCreature = actor => actor?.type === "npc";

/* ---------- text ---------- */

/** Description HTML as plain words; inline rolls and links keep their label. */
export function plainText(html) {
  return String(html ?? "")
    .replace(/\[\[[^\]]*\]\]\{([^}]*)\}/g, "$1")
    .replace(/\[\[\/\w+\s+([^\]#]+?)(?:\s*#[^\]]*)?\]\]/g, "$1")
    .replace(/@Damage\[([^\]]*(?:\][^\]]*)*?)\]\{([^}]*)\}/g, "$2")
    .replace(/@Damage\[((?:[^\[\]]|\[[^\]]*\])*)\]/g, (_, inner) => damageParts(inner).map(part => `${part.formula} ${part.type}`).join(" plus "))
    .replace(/@Check\[([^\]]*)\]\{([^}]*)\}/g, "$2")
    .replace(/@Check\[([^\]]*)\]/g, (_, inner) => { const check = checkOf(inner); return check ? `${check.basic ? "basic " : ""}${check.label} DC ${check.dc}` : ""; })
    .replace(/@Template\[([^\]]*)\]\{([^}]*)\}/g, "$2")
    .replace(/@Template\[([^\]]*)\]/g, (_, inner) => { const area = templateOf(inner); return area ? `${area.distance}-foot ${area.type}` : ""; })
    .replace(/@[A-Za-z]+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/@[A-Za-z]+\[[^\]]*\]/g, "")
    .replace(/<\/(p|li|h\d)>/gi, " ").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, " ").trim();
}

export const firstSentence = text => {
  const match = String(text ?? "").match(/^.*?[.!?](?=\s|$)/);
  return (match ? match[0] : String(text ?? "")).trim();
};

/* ---------- damage, checks, areas from PF2e's inline tags ---------- */

const DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "electricity", "fire", "force", "mental", "piercing", "poison", "slashing", "sonic", "spirit", "vitality", "void", "bleed", "precision", "untyped"];
// PF2e's own damage-type icons (src/module/system/damage/values.ts, DAMAGE_TYPE_ICONS).
export const DAMAGE_ICONS = Object.freeze({
  bleed: "droplet", acid: "vial", bludgeoning: "hammer", cold: "snowflake", electricity: "bolt", fire: "fire", force: "sparkles", mental: "brain",
  piercing: "bow-arrow", poison: "spider", slashing: "axe", sonic: "waveform-lines", spirit: "ghost", vitality: "sun", void: "skull"
});

function splitTop(text, separator = ",") {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    else if (ch === separator && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts.map(part => part.trim()).filter(Boolean);
}

/** "5d6[poison]" or "(2d6+4)[slashing],1d6[persistent,fire]" (the inside of @Damage[…], options dropped). */
export function damageParts(inner) {
  const body = splitTop(String(inner ?? ""), "|")[0] ?? "";
  return splitTop(body).map(part => {
    const match = part.match(/^(.*)\[([^\]]*)\]$/);
    const formula = (match ? match[1] : part).trim().replace(/^\((.*)\)$/, "$1").replace(/\s+/g, "");
    const tags = match ? match[2].split(",").map(tag => tag.trim().toLowerCase()) : [];
    const type = tags.find(tag => DAMAGE_TYPES.includes(tag)) ?? "";
    return { formula, type, persistent: tags.includes("persistent"), splash: tags.includes("splash") };
  }).filter(part => part.formula);
}

const SAVE_LABELS = { fortitude: "Fortitude", reflex: "Reflex", will: "Will" };
/** "reflex|dc:21|basic|options:area-effect" → Reflex DC 21, basic. */
export function checkOf(inner) {
  const parts = String(inner ?? "").split("|").map(part => part.trim());
  const type = parts[0]?.toLowerCase() ?? "";
  const dc = parts.map(part => part.match(/^dc:\s*(\d+)/i)?.[1]).find(Boolean);
  if (!type || !dc) return null;
  const label = L(globalThis.CONFIG?.PF2E?.saves?.[type] ?? globalThis.CONFIG?.PF2E?.skills?.[type]?.label ?? "") || SAVE_LABELS[type] || type[0].toUpperCase() + type.slice(1);
  return { type, dc: Number(dc), basic: parts.includes("basic"), label };
}

/** "type:cone|distance:30" or "cone|distance:30" → a 30-foot cone. */
export function templateOf(inner) {
  const parts = String(inner ?? "").split("|").map(part => part.trim());
  const typed = parts.find(part => /^type:/i.test(part));
  const type = (typed ? typed.slice(5) : parts.find(part => !part.includes(":")) ?? "").toLowerCase();
  const distance = Number(parts.map(part => part.match(/^distance:\s*(\d+)/i)?.[1]).find(Boolean));
  return type && distance ? { type, distance } : null;
}

const findTag = (html, tag) => {
  const at = String(html ?? "").indexOf(`@${tag}[`);
  if (at < 0) return null;
  let depth = 0;
  for (let i = at + tag.length + 1; i < html.length; i++) {
    if (html[i] === "[") depth++;
    else if (html[i] === "]" && --depth === 0) return html.slice(at + tag.length + 2, i);
  }
  return null;
};

/* ---------- recharges ---------- */

const ROLL_TAG = /\[\[\/(?:r|roll|gmr|gmroll|br|broll|sr|selfroll|pr|publicroll)\s+([^\]#]+?)\s*(?:#\s*([^\]]*?))?\s*\]\](?:\{([^}]*)\})?/gi;

/**
 * How an ability recharges, read from its text: PF2e writes "can't use Poison Breath again for
 * [[/gmr 1d4 #Recharge Poison Breath]]{1d4 rounds}". The tag is the main sign; the sentence alone counts too
 * (Giant Octopus' Ink Cloud: "[[/br 2d6 #rounds]]").
 */
export function rechargeOf(item) {
  const html = String(item?.system?.description?.value ?? "");
  for (const match of html.matchAll(ROLL_TAG)) {
    const [whole, formula, flavor = ""] = match;
    const before = html.slice(Math.max(0, match.index - 160), match.index);
    if (/recharge/i.test(flavor) || /can(?:'|’|no)t use [^.]*? again for\s*$/i.test(before.replace(/<[^>]*>/g, ""))) {
      return { formula: formula.trim(), flavor: flavor.trim() || `Recharge ${item.name}`, tag: whole };
    }
  }
  return null;
}

/** "When the dragon gets a critical success on a Strike, they recharge their Poison Breath." → Poison Breath. */
export function critRecharges(actor) {
  return list(actor?.itemTypes?.action).flatMap(item => {
    const text = plainText(item.system?.description?.value);
    const match = text.match(/critical (?:success|hit) on (?:a|an) (?:Strike|attack)[^.]*?recharges? (?:their|its|his|her) ([^.]+?)\./i);
    return match ? [{ source: item.name, target: match[1].trim() }] : [];
  });
}

const rechargeFlags = actor => actor?.flags?.[MODULE_ID]?.recharge ?? {};

/** Rounds left before a recharging ability is back (0 when it's ready). */
export function rechargeLeft(actor, itemId, combat = globalThis.game?.combat) {
  const entry = rechargeFlags(actor)[itemId];
  if (!entry || !combat || entry.combatId !== combat.id) return 0;
  return Math.max(0, number(entry.ready) - number(combat.round));
}

export async function setRecharge(actor, itemId, rounds, combat = globalThis.game?.combat) {
  if (!actor?.isOwner || !itemId) return;
  if (!combat || !(number(rounds) > 0)) return dropEntry(actor, "recharge", itemId);
  return actor.setFlag(MODULE_ID, `recharge.${itemId}`, { combatId: combat.id, ready: number(combat.round) + number(rounds), rolled: number(rounds) });
}

export const clearRecharge = (actor, itemId) => actor?.isOwner ? dropEntry(actor, "recharge", itemId) : null;

/** The ability a "Recharge Poison Breath" roll is about, on the creature that rolled it. */
export function rechargeItemFor(actor, flavor, { recent = [] } = {}) {
  const name = String(flavor ?? "").replace(/^\s*recharge\s*/i, "").trim().toLowerCase();
  if (!actor || !name) return null;
  // a character's abilities are feats too (Breath of the Dragon); PF2e tags it "Recharge Breath of the Dragon" while the
  // item is "Breath of the Dragon (Dragonblood)"
  const items = [...list(actor.itemTypes?.action), ...list(actor.itemTypes?.feat)].filter(item => rechargeOf(item));
  const plain = value => String(value ?? "").toLowerCase().replace(/\s*\([^)]*\)\s*$/, "").trim();
  return items.find(item => item.name.toLowerCase() === name)
    ?? items.find(item => rechargeOf(item).flavor.toLowerCase() === String(flavor).trim().toLowerCase())
    ?? items.find(item => plain(item.name) === plain(name))
    // "Recharge this ability" (the Dragonblood breath once its exemplar is chosen): the one just used, or the only one
    ?? (/^(?:this|the) (?:ability|action|activity)$/.test(name) ? recent.map(id => items.find(item => item.id === id)).find(Boolean) ?? (items.length === 1 ? items[0] : null) : null);
}

/**
 * Roll an ability's recharge as its own inline roll would, and start its timer. A creature's goes to the GM (PF2e's /gmr);
 * a character's is rolled in the open (PF2e's /r).
 */
export async function rollRecharge(actor, item) {
  const recharge = rechargeOf(item);
  const Roll = globalThis.Roll ?? globalThis.foundry?.dice?.Roll;
  if (!recharge || !Roll) return null;
  const roll = await new Roll(recharge.formula).evaluate();
  const flavor = /recharge/i.test(recharge.flavor) ? recharge.flavor : `Recharge ${item.name}`;
  const mode = /^\[\[\/(?:gmr|gmroll)\b/i.test(recharge.tag) || actor?.type === "npc" ? "gmroll" : globalThis.game?.settings?.get?.("core", "rollMode") ?? "publicroll";
  await setRecharge(actor, item.id, number(roll.total));
  await roll.toMessage({ speaker: globalThis.ChatMessage?.getSpeaker?.({ actor }) ?? {}, flavor, flags: { [MODULE_ID]: { rechargeItem: item.id } } }, { rollMode: mode });
  return roll;
}

/* ---------- the expected damage of a Strike (the suggestion) ---------- */

/** Average of a damage formula like "2d6+4" or "1d12 + 4". */
export function averageOf(formula) {
  let total = 0;
  const text = String(formula ?? "").replace(/\s+/g, "");
  for (const [term, sign, count, sides, flat] of text.matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/g)) {
    if (!term) continue;
    const value = sides ? (Number(count || 1) * (Number(sides) + 1)) / 2 : Number(flat);
    total += sign === "-" ? -value : value;
  }
  return total;
}

/** Chances of each degree for d20 + bonus against a DC: crit failure, failure, success, critical success (nat 20 and 1 shift one step). */
export function degreeChances(bonus, dc) {
  const out = [0, 0, 0, 0];
  for (let die = 1; die <= 20; die++) {
    const total = die + bonus;
    let degree = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
    if (die === 20) degree = Math.min(3, degree + 1);
    if (die === 1) degree = Math.max(0, degree - 1);
    out[degree] += 0.05;
  }
  return out;
}

export function expectedDamage(bonus, dc, average) {
  if (!Number.isFinite(dc)) return average;
  const [, , hit, crit] = degreeChances(bonus, dc);
  return hit * average + crit * average * 2;
}

/* ---------- rows ---------- */

const variantBonus = label => {
  const match = String(label ?? "").match(/([+−-]\s*\d+)/);
  return match ? Number(match[1].replace(/\s/g, "").replace("−", "-")) : null;
};
const traitLabel = trait => L(typeof trait === "string" ? globalThis.CONFIG?.PF2E?.npcAttackTraits?.[trait] ?? globalThis.CONFIG?.PF2E?.actionTraits?.[trait] ?? trait : trait?.label ?? trait?.name ?? "");
const traitSlug = trait => typeof trait === "string" ? trait : trait?.name ?? "";

export function damageView(parts) {
  return parts.map((part, index) => ({
    formula: part.formula, plus: index > 0, persistent: part.persistent,
    icon: DAMAGE_ICONS[part.type] ? `fa-solid fa-${DAMAGE_ICONS[part.type]}` : "", type: part.type ? L(globalThis.CONFIG?.PF2E?.damageTypes?.[part.type] ?? part.type) || part.type : ""
  }));
}

/** A Strike's traits as the row shows them: not "attack", and not the reach or range the Range column already says. */
export function strikeTraits(strike) {
  const seen = new Set();
  return list(strike.traits).concat(list(strike.weaponTraits)).filter(trait => {
    const slug = traitSlug(trait);
    if (!slug || slug === "attack" || /^(reach|range|range-increment)-/.test(slug) || seen.has(slug)) return false;
    seen.add(slug);
    return true;
  });
}
export const traitView = trait => ({ label: traitLabel(trait), em: traitSlug(trait) === "agile" });

/** Reach for a melee Strike, the range increment for a ranged one, in feet ("" when unknown). */
export function strikeRange(actor, item) {
  if (item?.isMelee !== false && !item?.isRanged) {
    const reach = number(actor?.getReach?.({ action: "attack", weapon: item }), 0);
    return reach ? `${reach}` : "";
  }
  const increment = item?.range?.increment ?? number(list(item?.system?.traits?.value).map(slug => String(slug).match(/^range(?:-increment)?-(\d+)/)?.[1]).find(Boolean), 0);
  return increment ? `${increment}` : "";
}

function strikeRow(actor, strike, economy, target) {
  const index = Math.min(mapIndex(economy), Math.max(0, (strike.variants?.length ?? 1) - 1));
  const label = strike.variants?.[index]?.label;
  const bonus = variantBonus(label) ?? number(strike.totalModifier);
  const penalty = String(label ?? "").match(/MAP\s*([−-]\s*\d+)/i)?.[1]?.replace(/\s/g, "").replace("-", "−") ?? "";
  const item = strike.item;
  const parts = Object.values(item?.system?.damageRolls ?? {}).map(roll => ({ formula: String(roll.damage ?? "").replace(/\s+/g, ""), type: String(roll.damageType ?? ""), persistent: roll.category === "persistent" }));
  const traits = strikeTraits(strike);
  const range = strikeRange(actor, item);
  const average = parts.reduce((sum, part) => sum + averageOf(part.formula), 0);
  const ac = target ? armorClass(target) : null;
  return {
    id: `strike:${item?.id}:${strike.slug}`, actionId: `strike:${item?.id}:${strike.slug}`, kind: "strike", cat: "strikes", name: strike.label ?? item?.name ?? "",
    roll: signed(bonus), rollTip: penalty ? F(C("BonusTip"), { label: strike.label, penalty }) : "", isBonus: true,
    damage: damageView(parts), range, rangeUnit: range ? "ft" : "",
    traits: traits.map(traitView),
    bonus, penalty, average, expected: expectedDamage(bonus, Number.isFinite(ac) ? ac : NaN, average),
    chance: Number.isFinite(ac) ? Math.round((degreeChances(bonus, ac)[2] + degreeChances(bonus, ac)[3]) * 100) : null,
    search: `${strike.label} ${traits.map(traitLabel).join(" ")}`.toLowerCase(), canUse: strike.canAttack !== false && strike.ready !== false
  };
}

/** The cost in the shape partials/cost.hbs draws (PF2e's action glyphs). */
function costGlyph(item) {
  const type = item.system?.actionType?.value ?? "action";
  if (type === "reaction") return { reaction: true, count: 0 };
  if (type === "free") return { free: true, count: 0 };
  if (type === "passive") return null;
  return { actions: true, count: number(item.system?.actions?.value, 1) || 1 };
}

const PER_LABELS = { turn: "turn", round: "round", PT1M: "minute", PT10M: "10 minutes", PT1H: "hour", PT24H: "day", day: "day", P1W: "week", P1M: "month", P1Y: "year" };

export function actionRow(actor, item, combat) {
  const html = String(item.system?.description?.value ?? "");
  const type = item.system?.actionType?.value ?? "action";
  const cat = type === "reaction" ? "reactions" : type === "passive" ? "passives" : "actions";
  const damageTag = findTag(html, "Damage");
  const checkTag = findTag(html, "Check");
  const templateTag = findTag(html, "Template");
  const check = checkTag ? checkOf(checkTag) : null;
  const area = templateTag ? templateOf(templateTag) : null;
  const text = plainText(html);
  const within = text.match(/within (\d+) (?:feet|foot)/i)?.[1] ?? "";
  const aura = list(item.system?.traits?.value).includes("aura") ? text.match(/(\d+)[- ](?:foot|feet)/i)?.[1] ?? "" : "";
  const recharge = rechargeOf(item);
  const left = recharge ? rechargeLeft(actor, item.id, combat) : 0;
  const frequency = item.system?.frequency;
  const uses = frequency && number(frequency.max) > 0 ? { value: number(frequency.value), max: number(frequency.max), per: PER_LABELS[frequency.per] ?? String(frequency.per ?? "") } : null;
  const cost = costGlyph(item);
  let rch = null;
  if (left > 0) {
    rch = { on: true, icon: "fa-solid fa-hourglass-half", label: F(C("Rounds"), { count: left }), tip: F(C("RechargeTip"), { count: left, round: number(combat?.round) + left, formula: recharge.formula }), clear: true };
  } else if (uses) {
    rch = { on: uses.value <= 0, icon: uses.value <= 0 ? "fa-solid fa-ban" : "", label: uses.value <= 0 ? L(C("Used")) : `${uses.value}/${uses.per}`, tip: F(C("UsesTip"), { value: uses.value, max: uses.max, per: uses.per }) };
  } else if (recharge) {
    rch = { on: false, label: recharge.formula, tip: F(C("RechargeReadyTip"), { formula: recharge.formula }) };
  }
  return {
    id: `item:${item.id}`, actionId: `item:${item.id}`, itemId: item.id, kind: type, cat, name: item.name,
    roll: check ? F(C("Dc"), { dc: check.dc }) : "", rollTip: check ? `${check.basic ? L(C("Basic")) + " " : ""}${check.label} DC ${check.dc}` : "", dc: Boolean(check), cost: check ? null : cost,
    damage: damageTag ? damageView(damageParts(damageTag)) : [], effect: damageTag ? "" : firstSentence(text), effectTip: text,
    range: area ? `${area.distance}` : within || aura, rangeUnit: area ? `ft ${area.type}` : within || aura ? "ft" : "",
    rch, waiting: left > 0 || Boolean(uses && uses.value <= 0),
    traits: list(item.system?.traits?.value).map(slug => ({ label: traitLabel(slug), em: false })),
    count: cost?.actions ? cost.count : 0, reaction: Boolean(cost?.reaction), recharge: Boolean(recharge), rechargeLeft: left,
    search: `${item.name} ${text}`.toLowerCase(), canUse: type !== "passive"
  };
}

/* ---------- the other categories ---------- */

export function conditionsView(actor, economy) {
  const rows = activeConditions(actor).map(condition => {
    const own = actor.items?.get?.(condition.id);
    const item = own ?? list(actor.conditions?.active).find(entry => entry?.id === condition.id);
    const granter = !own ? list(actor.conditions?.active).find(entry => list(entry?.system?.references?.children ?? []).some?.(child => child?.id === condition.id)) : null;
    const text = plainText(item?.system?.description?.value || item?.description || globalThis.game?.pf2e?.ConditionManager?.getCondition?.(condition.slug)?.description);
    return { ...condition, label: condition.value ? `${condition.name} ${condition.value}` : condition.name, text, own: Boolean(own), from: !own ? granter?.name ?? L(C("Granted")) : "" };
  });
  const have = new Set(rows.filter(row => row.value === null).map(row => row.slug));
  const choices = [...(globalThis.game?.pf2e?.ConditionManager?.conditions?.values?.() ?? [])]
    .filter(condition => condition?.slug && !have.has(condition.slug)).map(condition => ({ slug: condition.slug, name: condition.name }))
    .filter((entry, index, all) => all.findIndex(other => other.slug === entry.slug) === index).sort((a, b) => a.name.localeCompare(b.name));
  const turn = economy ? {
    left: economy.actions.left, max: economy.actions.max, pips: economy.actions.pips,
    reasons: rows.filter(row => ["stunned", "slowed", "quickened"].includes(row.slug)).map(row => ({ label: row.label, delta: row.slug === "quickened" ? "+1" : `−${row.value ?? 1}` }))
  } : null;
  return { rows, choices, canEdit: Boolean(actor.isOwner), turn };
}

const FACT_ROWS = { defenses: ["ac", "fortitude", "reflex", "will"], creature: ["hp", "weaknesses", "resistances", "immunities"] };

function intelView(actor) {
  const mode = revealMode();
  const known = new Set(knownFacts(partyKey(null), creatureKey(actor)));
  const shown = mode === "shown";
  const has = fact => shown || known.has(fact) || (["weaknesses", "resistances", "immunities"].includes(fact) && [...known].some(entry => entry.startsWith(`${fact}:`)));
  const iwr = immunitiesWeaknessesResistances(actor);
  const hp = hitPoints(actor);
  // What the party was told for a false fact, shown beside the real value. Always shown has no false facts.
  const lies = shown ? {} : knownLies(partyKey(null), creatureKey(actor));
  const told = fact => {
    if (!known.has(fact) || !(fact in lies)) return "";
    if (fact !== "hp") return factText(fact, lies[fact]);
    const fake = falseHitPoints(hp, lies.hp);
    return `${fake.value}/${fake.max}`;
  };
  const value = fact => {
    if (fact === "ac") return { text: String(armorClass(actor) ?? "—") };
    if (SAVE_KEYS.includes(fact)) { const mod = saveModifier(actor, fact); return { text: mod === null ? "—" : signed(mod) }; }
    if (fact === "hp") return { text: `${hp.value}/${hp.max}`, bar: hp.max ? Math.round(hp.value / hp.max * 100) : 0 };
    const entries = iwr[fact] ?? [];
    return entries.length ? { tags: entries.map(entry => title(entry.label)) } : { text: L(C("None")), word: true };
  };
  const row = fact => ({ fact, label: L(C(`Fact.${fact}`)), known: has(fact), lie: told(fact), ...value(fact) });
  const groups = Object.entries(FACT_ROWS).map(([key, facts]) => {
    const rows = facts.map(row);
    return { key, label: L(C(`Group.${key}`)), rows, count: `${rows.filter(entry => entry.known).length}/${rows.length}`, all: rows.every(entry => entry.known) };
  });
  const total = 1 + groups.reduce((sum, group) => sum + group.rows.length, 0);
  const count = (has("level") ? 1 : 0) + groups.reduce((sum, group) => sum + group.rows.filter(entry => entry.known).length, 0);
  const ids = actor.identificationDCs ?? null;
  const skillLabel = slug => L(globalThis.CONFIG?.PF2E?.skills?.[slug]?.label ?? slug) || slug;
  const recall = ids ? [
    ...list(ids.skills).map(slug => ({ label: skillLabel(slug), dc: ids.standard?.dc })),
    ...list(ids.lore).map((entry, index) => ({ label: index === 0 ? L(C("Lore")) : L(C("SpecificLore")), dc: entry.dc }))
  ].filter(entry => Number.isFinite(Number(entry.dc))) : [];
  return { level: actorLevel(actor), levelKnown: has("level"), levelLie: told("level"), count: `${count}/${total}`, groups, recall, editable: Boolean(globalThis.game?.user?.isGM), mode, shown };
}

function statsView(actor) {
  const perception = perceptionModifier(actor);
  const senses = list(actor.perception?.senses ?? actor.system?.perception?.senses).map(sense => sense?.label ?? sense?.type ?? String(sense)).filter(Boolean);
  const details = String(actor.system?.perception?.details ?? "").trim();
  const speeds = actor.system?.movement?.speeds ?? {};
  const speedList = ["land", "burrow", "climb", "fly", "swim"].map(type => {
    const value = number(speeds[type]?.value ?? (type === "land" ? actor.system?.attributes?.speed?.value : actor.system?.attributes?.speed?.otherSpeeds?.find?.(entry => entry.type === type)?.value), 0);
    return value ? { label: L(C(`Speed.${type}`)), value } : null;
  }).filter(Boolean);
  const immobile = activeConditions(actor).find(condition => ["immobilized", "restrained", "grabbed", "paralyzed", "petrified"].includes(condition.slug));
  const skills = Object.entries(actor.skills ?? {}).filter(([, skill]) => skill && Number.isFinite(Number(skill.mod)))
    .map(([slug, skill]) => ({ slug, label: skill.label ?? slug, mod: signed(skill.mod), trained: Boolean(skill.proficient ?? skill.rank) }))
    .sort((a, b) => Number(b.trained) - Number(a.trained) || a.label.localeCompare(b.label));
  const abilities = actor.system?.abilities ?? {};
  const attributes = ["str", "dex", "con", "int", "wis", "cha"].filter(key => abilities[key]).map(key => ({ label: L(C(`Attr.${key}`)), mod: signed(abilities[key].mod) }));
  const languages = list(actor.system?.details?.languages?.value).map(slug => L(globalThis.CONFIG?.PF2E?.languages?.[slug] ?? slug) || slug);
  const languageDetails = String(actor.system?.details?.languages?.details ?? "").trim();
  return {
    perception: perception === null ? "—" : signed(perception), senses: [...senses, details].filter(Boolean),
    speeds: speedList, immobile: immobile ? immobile.name : "",
    skills, attributes, languages: [...languages, languageDetails].filter(Boolean)
  };
}

function defensesView(actor) {
  const hp = hitPoints(actor);
  const acStat = actor.armorClass;
  const ac = armorClass(actor);
  // What lowers AC right now (Off-Guard −2), from PF2e's own breakdown of the AC.
  const lowered = list(acStat?.modifiers).filter(mod => mod?.enabled !== false && number(mod?.modifier) < 0 && mod?.type !== "ability").map(mod => `${mod.label} ${signed(mod.modifier)}`);
  const iwr = immunitiesWeaknessesResistances(actor);
  return {
    ac: ac === null ? "—" : String(ac), acNote: lowered.join(", "),
    hp: { value: hp.value, max: hp.max, temp: hp.temp, percent: hp.max ? Math.round(hp.value / hp.max * 100) : 0 },
    saves: SAVE_KEYS.map(key => { const mod = saveModifier(actor, key); return { label: L(C(`Save.${key}`)), value: mod === null ? "—" : signed(mod) }; }),
    immunities: iwr.immunities.map(entry => title(entry.label)),
    resistances: iwr.resistances.map(entry => title(entry.label)),
    weaknesses: iwr.weaknesses.map(entry => title(entry.label)),
    hardness: number(actor.system?.attributes?.hardness?.value, 0) || null
  };
}

function inventoryView(actor) {
  return list(actor.inventory?.contents ?? actor.inventory).map(item => ({ id: item.id, name: item.name, img: item.img, quantity: number(item.quantity, 1), qty: number(item.quantity, 1) > 1 }));
}

function notesView(actor) {
  const details = actor.system?.details ?? {};
  const pub = plainText(details.publicNotes);
  const priv = plainText(details.privateNotes);
  const blurb = String(details.blurb ?? "").trim();
  return { blurb, pub, priv, empty: !pub && !priv && !blurb };
}

/* ---------- the panel ---------- */

function headerOf(actor) {
  const traits = list(actor.system?.traits?.value).map(slug => L(globalThis.CONFIG?.PF2E?.creatureTraits?.[slug] ?? slug) || slug).map(text => text[0]?.toUpperCase() + text.slice(1));
  const rarity = actor.system?.traits?.rarity && actor.system.traits.rarity !== "common" ? L(globalThis.CONFIG?.PF2E?.rarityTraits?.[actor.system.traits.rarity] ?? actor.system.traits.rarity) : "";
  return { name: actor.name, sub: [F(C("Level"), { level: actorLevel(actor) }), [rarity, ...traits].filter(Boolean).join(", ")].filter(Boolean).join(" · ") };
}

/**
 * On your own turn with no actions left, the footer's button ends the turn instead of standing there faded. A pick that
 * can still be used (a free action, a reaction, an activity's held Strike) keeps its own button.
 */
export function endTurnButton(hud, go) {
  if (!hud.turn?.canEnd || !hud.economy || hud.economy.actions.left !== 0) return null;
  if (go ? !go.disabled : Boolean(liveBundle(hud.rawEconomy?.bundle))) return null;
  return { end: true, verb: L(C("NoActions")), name: L("ARCHUD.ActionHud.Turn.End"), icon: "fa-solid fa-flag-checkered", disabled: false, tip: L("ARCHUD.ActionHud.Turn.End") };
}

/** The Strike to suggest when nothing is picked: the most damage expected against the target (or, without one, on a hit). */
function suggestionOf(strikes, target) {
  const usable = strikes.filter(row => row.canUse && row.average > 0);
  if (!usable.length) return null;
  const ranked = [...usable].sort((a, b) => b.expected - a.expected);
  const best = ranked[0];
  const ac = target ? armorClass(target) : null;
  const lines = ranked.slice(0, 2).map(row => Number.isFinite(ac) ? F(C("SuggestLine"), { name: row.name, chance: row.chance, damage: row.expected.toFixed(1) }) : F(C("SuggestLineNoTarget"), { name: row.name, damage: row.average.toFixed(1) }));
  const tip = Number.isFinite(ac) ? F(C("SuggestTip"), { ac, lines: lines.join(" · "), name: best.name }) : F(C("SuggestTipNoTarget"), { lines: lines.join(" · "), name: best.name });
  return { id: best.id, name: best.name, damage: `≈${Math.round(best.expected)}`, tip };
}

/**
 * Everything the creature panel shows. `state.cat` is the picked category, `state.pick` the picked row.
 * `hud` is the HUD context (economy, target) already built for this render.
 */
export function creatureContext(actor, state, hud) {
  if (!isCreature(actor)) return null;
  const combat = globalThis.game?.combat ?? null;
  const economy = hud.economy ?? null;
  const target = hud.target ?? null;
  const strikes = strikesOf(actor).filter(strike => strike?.item && strike.visible !== false).map(strike => strikeRow(actor, strike, hud.rawEconomy, target));
  const items = list(actor.itemTypes?.action).map(item => actionRow(actor, item, combat));
  const rows = { strikes, actions: items.filter(row => row.cat === "actions"), reactions: items.filter(row => row.cat === "reactions"), passives: items.filter(row => row.cat === "passives") };
  const conditions = conditionsView(actor, economy);
  const inventory = inventoryView(actor);
  const counts = { strikes: strikes.length, actions: rows.actions.length, reactions: rows.reactions.length, passives: rows.passives.length, conditions: conditions.rows.length, inventory: inventory.length };
  counts.all = counts.strikes + counts.actions + counts.reactions + counts.passives;
  const cat = CAT_IDS.includes(state.cat) ? state.cat : "all";
  const index = CREATURE_CATS.map(entry => entry === "hr" ? { hr: true } : {
    ...entry, label: L(C(`Cat.${entry.id}`)), count: counts[entry.id] ?? null, hasCount: entry.id in counts, on: entry.id === cat, none: entry.id in counts && !counts[entry.id] && entry.id !== "all"
  });
  const all = [...strikes, ...rows.actions, ...rows.reactions, ...rows.passives];
  const picked = all.find(row => row.id === state.pick) ?? null;
  const sections = (cat === "all" ? ROW_CATS : ROW_CATS.includes(cat) ? [cat] : []).filter(key => cat !== "all" || rows[key].length)
    .map(key => ({ key, label: L(C(`Cat.${key}`)), rows: rows[key].map(row => ({ ...row, on: row.id === picked?.id })), sub: cat === "all" }));
  const show = key => cat === key || cat === "all";
  const suggestion = picked ? null : suggestionOf(strikes, target);

  // The footer: the turn, then one split button for the picked row (or the suggestion).
  const index_ = mapIndex(hud.rawEconomy);
  const steps = [1, 2, 3].map((step, i) => ({ step, done: i < index_, on: i === index_ }));
  const penalty = picked?.kind === "strike" && picked.penalty ? picked.penalty : index_ ? (index_ === 1 ? "−5" : "−10") : "";
  const left = economy?.actions?.left ?? null;
  let go = null;
  if (picked) {
    const verb = picked.kind === "strike" ? L(C("Strike")) : picked.kind === "passive" ? L(C("Post")) : L(C("Use"));
    let reason = "";
    if (picked.rechargeLeft > 0) reason = F(C("Recharging"), { count: picked.rechargeLeft });
    else if (picked.waiting) reason = L(C("NoUses"));
    else if (left !== null && picked.kind !== "strike" && picked.count > left) reason = F(C("NeedsActions"), { count: picked.count, left });
    else if (left !== null && picked.kind === "strike" && left < 1) reason = L(C("NoActions"));
    else if (picked.kind === "strike" && !picked.canUse) reason = L(C("CantStrike"));
    go = { verb, name: picked.name, id: picked.id, disabled: Boolean(reason), tip: reason || (picked.kind === "strike" ? L(C("StrikeTip")) : picked.kind === "passive" ? L(C("PostTip")) : L(C("UseTip"))) };
  }
  go = endTurnButton(hud, go) ?? go;
  const yours = Boolean(hud.turn?.canEnd);
  const menu = [
    { id: "damage", label: L(C("Menu.damage")), icon: "fa-solid fa-burst", disabled: picked?.kind !== "strike" },
    { id: "critical", label: L(C("Menu.critical")), icon: "fa-solid fa-burst", disabled: picked?.kind !== "strike" },
    { id: "endTurn", label: L(C("Menu.endTurn")), icon: "fa-solid fa-flag-checkered", disabled: !yours }
  ];
  const footer = {
    actions: economy ? { pips: economy.actions.pips } : null,
    steps, map: penalty, inCombat: Boolean(economy),
    conditions: conditions.rows.map(row => ({ id: row.id, img: row.img, value: row.value > 0 ? row.value : "", tip: `${row.label}: ${firstSentence(row.text)}` })),
    go, suggestion, menu, menuOpen: Boolean(state.menuOpen), menuTip: menu.filter(entry => !entry.disabled).map(entry => entry.label).join(", ") || L(C("Menu.title")),
    blocks: Boolean(economy) || conditions.rows.length > 0
  };

  return {
    header: headerOf(actor), cat, index, sections, columns: sections.length > 0, query: state.query ?? "",
    conditions: show("conditions") ? conditions : null,
    intel: show("intel") ? intelView(actor) : null,
    notes: show("notes") ? notesView(actor) : null,
    stats: show("stats") ? statsView(actor) : null,
    defenses: show("defenses") ? defensesView(actor) : null,
    inventory: show("inventory") ? { rows: inventory, empty: !inventory.length } : null,
    isAll: cat === "all", footer, picked: picked?.id ?? "", rowsById: Object.fromEntries(all.map(row => [row.id, row]))
  };
}

export const creatureCount = actor => isCreature(actor)
  ? strikesOf(actor).filter(strike => strike?.item && strike.visible !== false).length + list(actor.itemTypes?.action).length
  : 0;
