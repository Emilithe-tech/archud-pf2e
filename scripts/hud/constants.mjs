export const MODULE_ID = "archud-pf2e";

/** Library tabs, in display order. "companions" only appears when the actor has one. */
export const HUD_DOMAINS = Object.freeze(["strikes", "actions", "spells", "skills", "items", "companions", "macros"]);

export const HUD_WORKSPACES = Object.freeze({
  NORMAL: "normal",
  LIBRARY: "library",
  WEAPONS: "weapons",
  COMPOSER: "composer",
  COMPANION: "companion",
  SAVES: "saves"
});

export const AVAILABILITY = Object.freeze({
  AVAILABLE: "available",
  UNAVAILABLE: "unavailable"
});

/** GM-selected policy for what players learn about the creatures they target. */
export const REVEAL_MODES = Object.freeze({
  HIDDEN: "hidden",
  SHOWN: "shown",
  RECALL: "recall-knowledge",
  GM: "gm-toggle",
  MECHANIC: "mechanic"
});

/** What players see of a creature's health (board Round 62, Dec 9: "Health indication (should be drop down - always hidden - always
 *  approximate - reveal with intel - always visible)"). Reveal with intel: the health band until Hit Points is revealed, then exact. */
export const HEALTH_INDICATION = Object.freeze({ HIDDEN: "hidden", APPROXIMATE: "approximate", INTEL: "intel", VISIBLE: "visible" });
export const HEALTH_INDICATION_LABELS = Object.freeze({
  hidden: "ARCHUD.Settings.Health.hidden", approximate: "ARCHUD.Settings.Health.approximate", intel: "ARCHUD.Settings.Health.intel", visible: "ARCHUD.Settings.Health.visible"
});

export const REVEAL_MODE_LABELS = Object.freeze({
  [REVEAL_MODES.HIDDEN]: "Always hidden",
  [REVEAL_MODES.SHOWN]: "Always shown",
  [REVEAL_MODES.RECALL]: "Recall Knowledge",
  [REVEAL_MODES.GM]: "GM toggle",
  [REVEAL_MODES.MECHANIC]: "Mechanic auto reveal"
});

/** Modes in which a GM may hand out individual facts from the HUD. */
export const GRANTABLE_MODES = Object.freeze([REVEAL_MODES.RECALL, REVEAL_MODES.GM, REVEAL_MODES.MECHANIC]);

export const SAVE_KEYS = Object.freeze(["fortitude", "reflex", "will"]);
export const IWR_KEYS = Object.freeze(["weaknesses", "resistances", "immunities"]);

/** Facts about a target that can be revealed to players. */
export const INTEL_FACTS = Object.freeze([
  Object.freeze({ id: "level", label: "Level" }),
  Object.freeze({ id: "hp", label: "Hit Points" }),
  Object.freeze({ id: "ac", label: "AC" }),
  Object.freeze({ id: "fortitude", label: "Fortitude" }),
  Object.freeze({ id: "reflex", label: "Reflex" }),
  Object.freeze({ id: "will", label: "Will" }),
  Object.freeze({ id: "weaknesses", label: "Weaknesses" }),
  Object.freeze({ id: "resistances", label: "Resistances" }),
  Object.freeze({ id: "immunities", label: "Immunities" })
]);
export const INTEL_FACT_IDS = Object.freeze(INTEL_FACTS.map(fact => fact.id));

export const DEFAULT_RECALL_ORDER = "weaknesses, resistances, immunities, ac, will, reflex, fortitude, hp, level";

export const DEFAULT_HEALTH_BANDS = Object.freeze([
  Object.freeze({ id: "unharmed", label: "Unharmed", min: 100 }),
  Object.freeze({ id: "barely-hurt", label: "Barely Hurt", min: 75 }),
  Object.freeze({ id: "injured", label: "Injured", min: 50 }),
  Object.freeze({ id: "badly-injured", label: "Badly Injured", min: 25 }),
  Object.freeze({ id: "near-death", label: "Near Death", min: 1 }),
  Object.freeze({ id: "down", label: "Down", min: 0 })
]);

/** Conditions that leave a creature unable to act at all. */
export const INCAPACITATING_CONDITIONS = Object.freeze(["unconscious", "paralyzed", "petrified"]);

/** PF2e system actions that are movement: with movement tracking on, the token's path pays for these. */
export const TRACKED_MOVEMENT_ACTIONS = Object.freeze(["stride", "step"]);

/** Same character map as the PF2e system's getActionGlyph, for the Pathfinder2eActions font. */
const GLYPHS = Object.freeze({ 0: "F", free: "F", 1: "1", 2: "2", 3: "3", reaction: "R", "1 or 2": "1/2", "1 to 3": "1 - 3", "2 or 3": "2/3" });

export function actionGlyph(cost) {
  if (cost === null || cost === undefined || cost === "") return "";
  const value = typeof cost === "object" ? (cost.type === "action" ? cost.actions : cost.type) : cost;
  return GLYPHS[String(value).toLowerCase().trim()] ?? "";
}

export function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, number(value, min)));
}

export function setting(key, fallback = null) {
  try {
    return globalThis.game?.settings?.get?.(MODULE_ID, key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function localize(key, fallback = key) {
  const value = globalThis.game?.i18n?.localize?.(key);
  return value && value !== key ? value : fallback;
}
