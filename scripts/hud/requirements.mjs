/**
 * PF2e basic actions that only make sense in some situations. The HUD dims them and lists them after the actions you
 * can take right now, but doesn't block them: the GM may know better (a mount nearby, a fall in progress).
 */
import { getCombatEconomy } from "./economy.mjs";
import { hasCondition, heldShield } from "./pf2e.mjs";

function hasSpeed(actor, type) {
  const speeds = actor?.system?.movement?.speeds;
  const entry = speeds?.[type] ?? actor?.system?.attributes?.speed?.otherSpeeds?.find?.(speed => speed.type === type);
  return Number(entry?.value ?? entry?.total ?? 0) > 0;
}

const RULES = {
  burrow: actor => hasSpeed(actor, "burrow") ? "" : "Needs a burrow Speed.",
  fly: actor => hasSpeed(actor, "fly") ? "" : "Needs a fly Speed.",
  "arrest-a-fall": actor => hasSpeed(actor, "fly") ? "Only when you fall." : "Needs a fly Speed.",
  "grab-an-edge": () => "Only when you fall past an edge.",
  mount: () => "Only next to a willing creature that can carry you.",
  crawl: actor => hasCondition(actor, "prone") ? "" : "Only while prone.",
  stand: actor => hasCondition(actor, "prone") ? "" : "You're already standing.",
  "drop-prone": actor => hasCondition(actor, "prone") ? "You're already prone." : "",
  escape: actor => hasCondition(actor, "grabbed", "restrained", "immobilized") ? "" : "Only while grabbed, restrained or immobilized.",
  "raise-a-shield": actor => {
    const shield = heldShield(actor);
    if (!shield) return "You aren't holding a shield.";
    return shield.raised ? "Your shield is already raised." : "";
  },
  delay: actor => {
    const economy = getCombatEconomy(actor);
    return economy && economy.actions < (economy.limits?.actions ?? economy.actions) ? "Only before you act on your turn." : "";
  }
};

/** Why an action doesn't fit the situation right now, or "" when it does. */
export function situationalReason(actor, action) {
  if (action?.kind !== "system-action") return "";
  try {
    return RULES[action.actionSlug]?.(actor) ?? "";
  } catch {
    return "";
  }
}
