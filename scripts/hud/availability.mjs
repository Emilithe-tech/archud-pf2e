import { AVAILABILITY, setting } from "./constants.mjs";
import { combatantForActor, getCombatEconomy, isActiveCombatant } from "./economy.mjs";
import { bundleEnv, isIncapacitated } from "./pf2e.mjs";
import { actionKind, coveredBy } from "./bundles.mjs";
import { rechargeLeft } from "./creature.mjs";

const result = (state, reason = "") => ({ state, reason, available: state === AVAILABILITY.AVAILABLE });

/** The economy cost an action will charge, after the player's composer choices. */
export function resolvedCost(action, selections = {}) {
  const cost = { ...(action?.cost ?? { type: "action", actions: 1 }) };
  if (cost.variable) {
    const chosen = Number(selections?.actions);
    cost.actions = Number.isFinite(chosen) ? Math.min(cost.max, Math.max(cost.min, Math.round(chosen))) : cost.min;
  }
  if (action?.kind === "aux") cost.actions = Number(action.auxActions ?? cost.actions) || 0;
  return cost;
}

export function chosenCastOption(action, selections = {}) {
  const options = action?.castOptions ?? [];
  const index = Number(selections?.castOption);
  return options[Number.isInteger(index) ? index : -1] ?? options.find(option => option.usable) ?? options[0] ?? null;
}

/** Shared yes/no (with a reason) for every HUD button, the composer and execution. */
export function evaluateActionAvailability({ actor, action, selections = {}, combat = globalThis.game?.combat } = {}) {
  const user = globalThis.game?.user;
  if (!actor) return result(AVAILABILITY.UNAVAILABLE, "No actor selected.");
  if (!actor.isOwner && !user?.isGM) return result(AVAILABILITY.UNAVAILABLE, "You don't own this creature.");
  if (!action) return result(AVAILABILITY.UNAVAILABLE, "That action is no longer available.");
  if (action.kind === "macro") return result(AVAILABILITY.AVAILABLE);
  if (action.disabled) return result(AVAILABILITY.UNAVAILABLE, action.disabledReason || "Unavailable right now.");

  // "can't use it again for 1d4 rounds"
  const recharging = action.kind === "item-action" ? rechargeLeft(actor, action.itemId, combat) : 0;
  if (recharging > 0) return result(AVAILABILITY.UNAVAILABLE, `Recharging: ${recharging} ${recharging === 1 ? "round" : "rounds"} left.`);

  const cost = resolvedCost(action, selections);
  const incapacitated = isIncapacitated(actor);
  if (incapacitated && cost.type !== "passive") return result(AVAILABILITY.UNAVAILABLE, `You can't act while ${incapacitated}.`);

  if (action.kind === "spell") {
    const option = chosenCastOption(action, selections);
    if (!option) return result(AVAILABILITY.UNAVAILABLE, "No way to cast this spell right now.");
    if (!option.usable) return result(AVAILABILITY.UNAVAILABLE, option.expended ? "That slot is expended." : option.focusCost ? "Not enough Focus Points." : "No uses left at that rank.");
  }
  if (action.kind === "strike" && action.canAttack === false && !selections?.aux) {
    return result(AVAILABILITY.UNAVAILABLE, action.disabledReason || "You can't attack with this right now.");
  }

  const enforce = setting("enforceEconomy", true);
  const combatant = combatantForActor(actor, combat);
  if (!enforce || !combatant) return result(AVAILABILITY.AVAILABLE);

  const onTurn = isActiveCombatant(combatant, combat);
  const economy = getCombatEconomy(actor, combat);
  // Part of an activity already paid for (the second Strike of Flurry of Blows): nothing more to pay.
  if (cost.type === "action" && cost.actions > 0 && coveredBy(economy?.bundle, actionKind(action, selections), action, bundleEnv(actor))) cost.actions = 0;
  if (cost.type === "action" && cost.actions > 0 && !onTurn) return result(AVAILABILITY.UNAVAILABLE, "It isn't your turn.");
  if (economy && cost.type === "reaction" && (cost.reactions ?? 1) > economy.reactions) return result(AVAILABILITY.UNAVAILABLE, "No reaction left.");
  if (economy && cost.type === "action" && cost.actions > economy.actions) {
    return result(AVAILABILITY.UNAVAILABLE, economy.actions ? `Needs ${cost.actions} actions; ${economy.actions} left.` : "No actions left.");
  }
  return result(AVAILABILITY.AVAILABLE);
}

/**
 * Availability of an action's card: available when any choice its composer offers is.
 * A spell tries each way to cast it; a weapon tries each of its auxiliary actions.
 */
export function cardAvailability({ actor, action, combat = globalThis.game?.combat } = {}) {
  const base = evaluateActionAvailability({ actor, action, selections: {}, combat });
  if (base.available || !action?.configurable) return base;
  const choices = action.kind === "spell" ? (action.castOptions ?? []).map((option, index) => ({ castOption: index }))
    : action.kind === "strike" ? Array.from({ length: Number(action.auxCount) || 0 }, (_, index) => ({ aux: String(index) }))
    : [];
  for (const selections of choices) {
    if (evaluateActionAvailability({ actor, action, selections, combat }).available) return result(AVAILABILITY.AVAILABLE);
  }
  return base;
}
