/**
 * Thin read-only adapters over PF2e actor data. Every other HUD module reads the
 * system through these so a PF2e data change only needs fixing in one place.
 */
import { INCAPACITATING_CONDITIONS, SAVE_KEYS, number } from "./constants.mjs";

const list = value => Array.isArray(value) ? value : value && typeof value[Symbol.iterator] === "function" ? [...value] : [];

export function attributesOf(actor) {
  return actor?.attributes ?? actor?.system?.attributes ?? {};
}

export function hitPoints(actor) {
  const hp = attributesOf(actor).hp ?? {};
  return { value: Math.max(0, number(hp.value)), max: Math.max(0, number(hp.max)), temp: Math.max(0, number(hp.temp)) };
}

export function armorClass(actor) {
  const ac = attributesOf(actor).ac;
  return ac && Number.isFinite(Number(ac.value)) ? Number(ac.value) : null;
}

export function heldShield(actor) {
  const shield = attributesOf(actor).shield;
  if (!shield?.itemId) return null;
  return {
    itemId: shield.itemId,
    name: String(shield.name ?? "Shield"),
    ac: number(shield.ac),
    hardness: number(shield.hardness),
    value: Math.max(0, number(shield.hp?.value)),
    max: Math.max(0, number(shield.hp?.max)),
    raised: Boolean(shield.raised),
    broken: Boolean(shield.broken),
    destroyed: Boolean(shield.destroyed)
  };
}

export function heroPoints(actor) {
  const points = actor?.system?.resources?.heroPoints;
  return points && number(points.max) > 0 ? { value: Math.max(0, number(points.value)), max: number(points.max) } : null;
}

export function focusPoints(actor) {
  const points = actor?.system?.resources?.focus;
  return points && number(points.max) > 0 ? { value: Math.max(0, number(points.value)), max: number(points.max) } : null;
}

export function perceptionModifier(actor) {
  const perception = actor?.perception ?? actor?.system?.perception;
  const mod = perception?.mod ?? perception?.value ?? perception?.totalModifier;
  return Number.isFinite(Number(mod)) ? Number(mod) : null;
}

/** Land Speed in feet. PF2e 8 publishes speeds under system.movement; older data used attributes.speed. */
export function landSpeed(actor) {
  const system = actor?.system ?? {};
  const candidates = [system.movement?.speeds?.land?.value, system.attributes?.speed?.total, system.attributes?.speed?.value];
  const speed = candidates.map(Number).find(value => Number.isFinite(value) && value > 0);
  return speed ?? 25;
}

export function actorLevel(actor) {
  return number(actor?.level ?? actor?.system?.details?.level?.value);
}

export function saveModifier(actor, key) {
  if (!SAVE_KEYS.includes(key)) return null;
  const statistic = actor?.saves?.[key];
  const mod = statistic?.mod ?? actor?.system?.saves?.[key]?.value ?? actor?.system?.saves?.[key]?.totalModifier;
  return Number.isFinite(Number(mod)) ? Number(mod) : null;
}

export function getCondition(actor, slug) {
  if (typeof actor?.getCondition === "function") return actor.getCondition(slug) ?? null;
  return list(actor?.conditions?.active ?? actor?.itemTypes?.condition).find(condition => condition?.slug === slug) ?? null;
}

export function hasCondition(actor, ...slugs) {
  if (typeof actor?.hasCondition === "function") return actor.hasCondition(...slugs);
  return slugs.some(slug => Boolean(getCondition(actor, slug)));
}

/** A valued condition's value; a valueless condition that is present counts as 1. */
export function conditionValue(actor, slug) {
  const condition = getCondition(actor, slug);
  if (!condition) return 0;
  const value = condition.value ?? condition.system?.value?.value;
  return value === null || value === undefined ? 1 : Math.max(0, number(value));
}

export function isIncapacitated(actor) {
  return INCAPACITATING_CONDITIONS.find(slug => hasCondition(actor, slug)) ?? null;
}

export function activeConditions(actor) {
  return list(actor?.conditions?.active ?? actor?.itemTypes?.condition)
    .filter(condition => condition && condition.active !== false)
    .map(condition => {
      const value = condition.value ?? null;
      // Names a valued condition with its value already ("Stunned 1"); keep the bare name so callers add it once.
      const name = String(condition._source?.name ?? condition.name ?? "").replace(value === null ? /$^/ : new RegExp(`\\s+${value}$`), "");
      return { id: condition.id, slug: condition.slug, name, img: condition.img, value };
    });
}

function iwrEntries(collection) {
  return list(collection).map(entry => ({
    type: String(entry?.type ?? ""),
    label: String(entry?.label ?? entry?.type ?? ""),
    applicationLabel: String(entry?.applicationLabel ?? entry?.label ?? entry?.type ?? ""),
    typeLabel: String(entry?.typeLabel ?? entry?.applicationLabel ?? entry?.type ?? ""),
    value: entry?.value ?? null
  })).filter(entry => entry.type || entry.label);
}

export function immunitiesWeaknessesResistances(actor) {
  const attributes = attributesOf(actor);
  return {
    weaknesses: iwrEntries(attributes.weaknesses),
    resistances: iwrEntries(attributes.resistances),
    immunities: iwrEntries(attributes.immunities)
  };
}

export function isCharacter(actor) {
  return actor?.type === "character";
}

export function hasTrait(actor, trait) {
  const traits = actor?.traits ?? actor?.system?.traits?.value;
  if (traits instanceof Set) return traits.has(trait);
  return list(traits).includes(trait);
}

/** The party this actor belongs to: its own party membership first, then the world's active party. */
export function partyFor(actor) {
  const own = list(actor?.parties)[0];
  if (own) return own;
  const party = globalThis.game?.actors?.party ?? null;
  return party && list(party.members).some(member => member?.id === actor?.id) ? party : null;
}

export function partyMembers(party) {
  return list(party?.members).filter(Boolean);
}

export function isPartyMember(actor) {
  return Boolean(partyFor(actor)) || actor?.alliance === "party" || Boolean(actor?.hasPlayerOwner);
}

/** Familiars, animal companions, eidolons and other minions this actor commands. */
export function companionsFor(actor) {
  if (!actor) return [];
  const found = new Map();
  if (actor.familiar) found.set(actor.familiar.id, actor.familiar);
  const ownedByMaster = candidate => {
    if (!candidate || candidate.id === actor.id) return false;
    if (candidate.type === "familiar") return candidate.system?.master?.id === actor.id;
    if (!(hasTrait(candidate, "minion") || hasTrait(candidate, "eidolon"))) return false;
    const owners = list(globalThis.game?.users).filter(user => !user.isGM && actor.testUserPermission?.(user, "OWNER"));
    return owners.length > 0 && owners.every(user => candidate.testUserPermission?.(user, "OWNER"));
  };
  const pool = [
    ...list(globalThis.game?.combat?.combatants).map(combatant => combatant.actor),
    ...partyMembers(partyFor(actor))
  ];
  for (const candidate of pool) if (ownedByMaster(candidate)) found.set(candidate.id, candidate);
  return [...found.values()];
}

/** Respect PF2e's token name visibility so the HUD never leaks a hidden NPC name. */
export function playersCanSeeName(token) {
  const document = token?.document ?? token;
  if (typeof document?.playersCanSeeName === "boolean") return document.playersCanSeeName;
  return true;
}

/** A token's name as this user may see it: a hidden NPC name reads "Unknown Creature" for players. */
export function visibleName(token, name = null) {
  const document = token?.document ?? token;
  const shown = name ?? document?.name ?? document?.actor?.name ?? "";
  if (!document || globalThis.game?.user?.isGM || playersCanSeeName(document)) return shown;
  return globalThis.game?.i18n?.localize?.("ARCHUD.ActionHud.TargetPanel.UnknownName") ?? "Unknown Creature";
}

export function strikesOf(actor) {
  return list(actor?.system?.actions).filter(Boolean);
}

export function pf2eActions() {
  return globalThis.game?.pf2e?.actions ?? null;
}

export function pf2eAction(slug) {
  const actions = pf2eActions();
  return actions?.get?.(slug) ?? null;
}

/**
 * Is an enemy within this creature's melee reach right now? For what an activity gives "if you end your movement within
 * melee reach of at least one enemy" (Sudden Charge). null when the scene can't say (no token, no sides).
 */
export function enemyInReach(actor) {
  const token = actor?.getActiveTokens?.(true, false)?.[0] ?? actor?.token?.object ?? null;
  const tokens = globalThis.canvas?.tokens?.placeables;
  const side = actor?.alliance;
  if (!token || !Array.isArray(tokens) || !side || typeof token.distanceTo !== "function") return null;
  const reach = Number(actor.getReach?.({ action: "attack" })) || 5;
  return tokens.some(other => other !== token && other.actor?.alliance && other.actor.alliance !== side && !other.document?.hidden && !other.actor.isDead && token.distanceTo(other) <= reach);
}

/** What the bundle rules may ask of the scene (bundles.mjs stays free of Foundry). */
export const bundleEnv = actor => ({ enemyInReach: () => enemyInReach(actor) });
