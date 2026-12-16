/**
 * Initiative in the HUD's target column, PF2e style: before the encounter starts (or when joining late) the creature
 * rolls Perception or the skill the GM calls for; afterwards the card shows the roll and its place in the order.
 */
import { combatantForActor } from "./economy.mjs";

const SKILL_ORDER = Object.freeze(["perception", "stealth", "deception", "diplomacy", "intimidation", "performance", "survival", "athletics", "acrobatics", "society", "nature", "arcana", "occultism", "religion", "medicine", "crafting", "thievery"]);
const signed = value => (Number(value) >= 0 ? `+${Number(value)}` : `−${Math.abs(Number(value))}`);
const titleCase = value => String(value ?? "").replace(/(^|[-\s])\w/g, match => match.toUpperCase()).replace(/-/g, " ");

/** The skill this creature rolls initiative with right now. */
export function initiativeStatistic(actor) {
  return String(actor?.system?.initiative?.statistic ?? actor?.initiative?.statistic?.slug ?? "perception");
}

export function initiativeKinds(actor) {
  const skills = actor?.skills ?? {};
  const slugs = [...SKILL_ORDER.filter(slug => slug === "perception" || skills[slug]), ...Object.keys(skills).filter(slug => !SKILL_ORDER.includes(slug))];
  return slugs.map(slug => {
    const statistic = slug === "perception" ? actor?.perception : skills[slug] ?? actor?.getStatistic?.(slug);
    const mod = Number(statistic?.mod ?? statistic?.check?.mod);
    return { id: slug, label: statistic?.label ?? titleCase(slug), mod: Number.isFinite(mod) ? mod : null };
  });
}

export function initiativeContext(actor, state = {}) {
  const combat = globalThis.game?.combat;
  const combatant = combatantForActor(actor, combat);
  // A companion acts on its master's turn: no initiative of its own to roll.
  if (!combat || !combatant || combatant.isSeat) return null;
  const needsRoll = combatant.initiative === null || combatant.initiative === undefined;
  if (combat.started && !needsRoll) return null;
  const user = globalThis.game?.user;
  const i18n = globalThis.game?.i18n;
  const L = key => i18n?.localize?.(`ARCHUD.ActionHud.Initiative.${key}`) ?? key;
  const F = (key, data) => i18n?.format?.(`ARCHUD.ActionHud.Initiative.${key}`, data) ?? key;
  const kinds = initiativeKinds(actor);
  const chosenId = needsRoll ? state.initiativeKind || initiativeStatistic(actor) : initiativeStatistic(actor);
  const chosen = kinds.find(kind => kind.id === chosenId) ?? kinds[0] ?? { id: "perception", label: "Perception", mod: null };
  const combatants = Array.from(combat.combatants ?? []);
  const pending = combatants.filter(entry => (entry.initiative === null || entry.initiative === undefined) && (user?.isGM || entry.visible !== false));
  const others = pending.filter(entry => entry.id !== combatant.id).length;
  const order = Array.from(combat.turns ?? combatants);
  const place = order.findIndex(entry => entry.id === combatant.id) + 1;
  const npcs = user?.isGM ? combatants.filter(entry => entry.isNPC && (entry.initiative === null || entry.initiative === undefined) && !entry.isDefeated).length : 0;
  return {
    kind: "roll",
    rollKind: { id: chosen.id, label: chosen.label },
    kinds: kinds.map(kind => ({ id: kind.id, label: kind.label, hint: kind.mod === null ? "" : signed(kind.mod), on: kind.id === chosen.id })),
    kindsOpen: needsRoll && Boolean(state.initiativeKindsOpen),
    combatantId: combatant.id,
    needsRoll,
    rolled: !needsRoll,
    value: needsRoll ? null : combatant.initiative,
    canRoll: needsRoll && Boolean(combatant.isOwner || user?.isGM),
    formula: chosen.mod === null ? `1d20 · ${chosen.label}` : `1d20 ${signed(chosen.mod)} · ${chosen.label}`,
    prompt: L(combat.started ? "Late" : "Prompt"),
    phase: needsRoll || !place ? "" : F("Place", { number: place, range: order.length }),
    status: others ? F("WaitingFor", { count: others }) : L(combat.started ? "Joining" : "AllIn"),
    npcs,
    npcLabel: npcs ? F("RollNpcs", { count: npcs }) : ""
  };
}

/** Roll this creature's initiative with the chosen skill, through PF2e's own encounter roll. */
export async function rollInitiativeWith(actor, statistic, combat = globalThis.game?.combat) {
  const combatant = combatantForActor(actor, combat);
  if (!combat || !combatant) return null;
  if (statistic && statistic !== initiativeStatistic(actor) && actor.system?.initiative) {
    await actor.update({ "system.initiative.statistic": statistic });
  }
  return combat.rollInitiative([combatant.id], { skipDialog: true });
}
