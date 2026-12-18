/**
 * Automatic reveals for the Recall Knowledge and mechanic modes. These run only
 * on the primary GM's client, because the knowledge store is a world setting.
 */
import { MODULE_ID, RECALL_FALSE, REVEAL_MODES, SAVE_KEYS, number, setting } from "./constants.mjs";
import { isPartyMember, playersCanSeeName } from "./pf2e.mjs";
import { isLeadWindow } from "./windows.mjs";
import { askQuestion } from "./recall-ask.mjs";
import { creatureKey, factText, inventLie, isAlly, iwrSlug, knownFacts, nextRecallFacts, partyKey, recallOrder, revealFacts, revealMode } from "./target-intel.mjs";

const CATEGORY_FACT = Object.freeze({ weakness: "weaknesses", resistance: "resistances", immunity: "immunities" });
const escape = value => globalThis.foundry?.utils?.escapeHTML?.(String(value ?? "")) ?? String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]);

export function isPrimaryGM(user = globalThis.game?.user) {
  const active = globalThis.game?.users?.activeGM;
  // And of that GM's windows, one
  return (active ? active.id === user?.id : Boolean(user?.isGM)) && isLeadWindow();
}

export function resolveActor(ref) {
  if (!ref) return null;
  const resolved = globalThis.fromUuidSync?.(ref) ?? null;
  return resolved?.actor ?? (resolved?.documentName === "Actor" ? resolved : null);
}

export function targetOf(context) {
  return resolveActor(context?.target?.token) ?? resolveActor(context?.target?.actor);
}

export function rollerOf(message, context) {
  return message?.actor ?? resolveActor(context?.token) ?? resolveActor(context?.actor);
}

/** Only count rolls the players could actually see. */
export function visibleToPlayers(message) {
  if (!message) return false;
  if (message.blind) return false;
  const whisper = Array.from(message.whisper ?? []);
  if (!whisper.length) return true;
  return whisper.some(id => !globalThis.game?.users?.get?.(id)?.isGM);
}

export function isRecallKnowledge(context) {
  return context?.type === "skill-check" && Array.from(context.options ?? []).some(option => option === "action:recall-knowledge" || String(option).startsWith("action:recall-knowledge:"));
}

const DEGREES = Object.freeze(["criticalFailure", "failure", "success", "criticalSuccess"]);

/** A check's degree of success against a DC, with a natural 20 or 1 moving it one step. */
export function degreeOfSuccess(total, dc, die = null) {
  if (!Number.isFinite(Number(total)) || !Number.isFinite(Number(dc))) return null;
  const margin = Number(total) - Number(dc);
  let step = margin >= 10 ? 3 : margin >= 0 ? 2 : margin > -10 ? 1 : 0;
  if (Number(die) === 20) step = Math.min(3, step + 1);
  else if (Number(die) === 1) step = Math.max(0, step - 1);
  return DEGREES[step];
}

/** The outcome of a Recall Knowledge message: PF2e's, or worked out from the DC the HUD gave it. */
export function recallOutcome(message, context, tagged) {
  if (context?.outcome) return context.outcome;
  const dc = context?.dc?.value ?? tagged?.dc;
  const roll = message?.rolls?.[0];
  const die = roll?.dice?.[0]?.total ?? null;
  return degreeOfSuccess(roll?.total, dc, die);
}

/** Facts to reveal for a Recall Knowledge result: 1 on a success, more on a critical success. */
export function recallFactsFor(outcome, known, order) {
  if (outcome === "criticalSuccess") return nextRecallFacts(known, Math.max(1, number(setting("recallCriticalFacts", 2), 2)), order);
  if (outcome === "success") return nextRecallFacts(known, 1, order);
  return [];
}

/** With False information on a critical failure on Auto, a critical failure reveals what a success would (the next
 *  fact in the order), with a made-up value: fact → value. */
export function recallLiesFor(outcome, target, known, { order, rng = Math.random } = {}) {
  if (outcome !== "criticalFailure" || setting("recallFalse", RECALL_FALSE.OFF) !== RECALL_FALSE.AUTO) return null;
  const [fact] = nextRecallFacts(known, 1, order);
  if (!fact) return null;
  const lie = inventLie(target, fact, rng);
  return lie === null ? null : { [fact]: lie };
}

/** Read the IWR applications PF2e embeds in a damage-taken message. */
export function iwrApplicationsFrom(content) {
  const match = String(content ?? "").match(/data-applications="([^"]*)"/);
  if (!match) return [];
  const decoded = match[1].replace(/&quot;/g, "\"").replace(/&#34;/g, "\"").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'");
  try {
    const parsed = JSON.parse(decoded);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function mechanicFactsFor(message, context) {
  const type = context?.type;
  if (type === "attack-roll") {
    const target = targetOf(context);
    const roller = rollerOf(message, context);
    if (!target || isAlly(target, null) || !context.outcome || !isPartyMember(roller)) return null;
    return { target, roller, facts: ["ac"] };
  }
  if (type === "saving-throw") {
    const creature = rollerOf(message, context);
    if (!creature || isAlly(creature, null)) return null;
    const domains = Array.from(context.domains ?? []);
    const save = SAVE_KEYS.find(key => domains.includes(key) || context.identifier === key || context.statistic === key);
    return save ? { target: creature, roller: resolveActor(context?.origin?.actor) ?? null, facts: [save] } : null;
  }
  if (type === "damage-taken") {
    const creature = message?.actor ?? null;
    if (!creature || isAlly(creature, null)) return null;
    const facts = iwrApplicationsFrom(message.content)
      .filter(application => CATEGORY_FACT[application?.category] && !application.ignored)
      .map(application => `${CATEGORY_FACT[application.category]}:${iwrSlug(application.type)}`)
      .filter(fact => !fact.endsWith(":"));
    return facts.length ? { target: creature, roller: null, facts } : null;
  }
  return null;
}

const factLabel = fact => {
  const [category, detail] = fact.split(":");
  const name = category[0].toUpperCase() + category.slice(1);
  return detail ? `${name} (${detail.replace(/-/g, " ")})` : name;
};

/** The whisper a reveal sends the roller's owners and the GMs; a false reveal's reads the same, and the GMs get a
 *  second one naming the made-up values. */
export async function announce(target, facts, roller, lies = null) {
  if (!setting("announceReveals", true) || !facts.length || !globalThis.ChatMessage?.create) return;
  const labels = facts.map(factLabel);
  const owners = Array.from(globalThis.game?.users ?? []).filter(user => !user.isGM && roller?.testUserPermission?.(user, "OWNER")).map(user => user.id);
  const gms = Array.from(globalThis.game?.users ?? []).filter(user => user.isGM).map(user => user.id);
  const token = target.token ?? target.getActiveTokens?.()[0]?.document ?? null;
  const hidden = token && !playersCanSeeName(token);
  const name = escape(hidden ? globalThis.game?.i18n?.localize?.("ARCHUD.ActionHud.TargetPanel.UnknownName") ?? "Unknown Creature" : target.name ?? "the creature");
  await globalThis.ChatMessage.create({
    content: `<p><strong>Target intel</strong> · ${name}: ${labels.map(escape).join(", ")} now shows in the HUD.</p>`,
    whisper: owners.length ? [...owners, ...gms] : [],
    speaker: { alias: "Action HUD" },
    flags: { [MODULE_ID]: { intelNotice: true } }
  });
  const made = Object.entries(lies ?? {}).filter(([fact]) => facts.includes(fact));
  if (!made.length || !gms.length) return;
  const who = escape(roller?.name ?? "the party");
  const told = made.map(([fact, value]) => `${escape(factLabel(fact))} ${escape(factText(fact, value))}`).join(", ");
  await globalThis.ChatMessage.create({
    content: `<p><strong>Target intel</strong> · ${escape(target.name ?? "")}: false information in ${who}'s HUD: ${told}.</p>`,
    whisper: gms,
    speaker: { alias: "Action HUD" },
    flags: { [MODULE_ID]: { intelNotice: true, falseIntel: true } }
  });
}

/**
 * What a Recall Knowledge result reveals, and the whisper it sends: the picked fact (or the next in the order) on a
 * success, more on a critical success, a made-up value on a critical failure with False information on Auto. With it
 * Off, a critical failure is left to the GM (onQuestion) for the fact a success would have given.
 */
export async function recallReveal({ target, roller, party, outcome, picked = null, onQuestion = null }) {
  const known = knownFacts(party, creatureKey(target));
  const pick = picked && !known.includes(picked) ? picked : null;
  const order = pick ? [pick, ...recallOrder().filter(fact => fact !== pick)] : undefined;
  if (outcome === "criticalFailure" && onQuestion && setting("recallFalse", RECALL_FALSE.OFF) !== RECALL_FALSE.AUTO) {
    const [fact] = nextRecallFacts(known, 1, order);
    if (fact) await onQuestion(fact);
    return [];
  }
  const lies = recallLiesFor(outcome, target, known, { order });
  const facts = lies ? Object.keys(lies) : recallFactsFor(outcome, known, order);
  const added = await revealFacts(target, facts, { party, lies });
  await announce(target, added, roller, lies);
  return added;
}

export async function handleIntelMessage(message) {
  if (!isPrimaryGM()) return null;
  if (message?.flags?.[MODULE_ID]?.intelNotice) return null;
  const mode = revealMode();
  if (![REVEAL_MODES.RECALL, REVEAL_MODES.MECHANIC].includes(mode)) return null;
  const context = message?.flags?.pf2e?.context;
  if (!context) return null;

  if (mode === REVEAL_MODES.RECALL) {
    if (!isRecallKnowledge(context)) return null;
    const tagged = message?.flags?.[MODULE_ID]?.recall ?? null;
    const target = targetOf(context) ?? resolveActor(tagged?.target);
    const roller = rollerOf(message, context);
    if (!target || target.type !== "npc" || isAlly(target, null) || !isPartyMember(roller)) return null;
    // With Players choose what they learn, the roller's pick (recall-ask.mjs) decides what this check reveals.
    if (setting("recallAsk", false) === true) return null;
    const party = partyKey(roller);
    const targetRef = context?.target?.token ?? context?.target?.actor ?? tagged?.target ?? target.uuid;
    return recallReveal({ target, roller, party, outcome: recallOutcome(message, context, tagged),
      onQuestion: fact => askQuestion({ target, targetRef, roller, party, fact, asked: false }) });
  }

  if (!visibleToPlayers(message)) return null;
  const found = mechanicFactsFor(message, context);
  if (!found) return null;
  const party = found.roller ? partyKey(found.roller) : partyKey(null);
  const added = await revealFacts(found.target, found.facts, { party });
  if (setting("announceMechanicReveals", false)) await announce(found.target, added, found.roller);
  return added;
}

export function registerIntelHooks() {
  globalThis.Hooks.on("createChatMessage", message => {
    handleIntelMessage(message).catch(error => console.error(`${MODULE_ID} | Target intel reveal failed`, error));
  });
}
