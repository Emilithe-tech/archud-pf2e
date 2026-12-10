/**
 * Rolls made outside the HUD (the character sheet, PF2e's chat cards, macros) spend the turn's actions and advance MAP
 * too, so the HUD's count stays right. Read from the chat message PF2e posts: a Strike's attack roll, a PF2e action's
 * check ("action:trip"), a spell's cast card, or an action or feat posted to chat. The HUD's own actions are counted
 * when it runs them, so messages made while the HUD is acting are skipped.
 */
import { MODULE_ID, setting } from "./constants.mjs";
import { normalizeCost } from "./discovery.mjs";
import { combatantForActor, economyAfter, getCombatEconomy } from "./economy.mjs";
import { actionUndoRecord, appendUndoChanges } from "./undo.mjs";
import { spellCost } from "./spells.mjs";
import { WINDOW_ID } from "./windows.mjs";

let acting = 0;

/** This window. The same user can have Foundry open twice (Dec 10 testing: each window counted the other's rolls). */
const SESSION = WINDOW_ID;

/** Run something the HUD counts itself; chat messages it makes meanwhile aren't counted again. */
export async function asHud(work) {
  acting += 1;
  try { return await work(); } finally { setTimeout(() => { acting = Math.max(0, acting - 1); }, 400); }
}

/**
 * Before a message is made (preCreate runs only in the window making it): note which window made it, and whether the HUD
 * did. That holds however late the message arrives, where the 400 ms after asHud only covers a quick server.
 */
export function markMessage(message, session = SESSION) {
  const from = { session, hud: acting > 0 };
  try { message?.updateSource?.({ flags: { [MODULE_ID]: { from } } }); } catch { /* a message that can't take flags isn't counted */ }
  return from;
}

/** Whether this window counts the message: one it made, not through the HUD. A message without the mark: its author's. */
export function countsHere(message, { session = SESSION, user = globalThis.game?.user } = {}) {
  const from = message?.flags?.[MODULE_ID]?.from;
  if (from?.session) return from.session === session && !from.hud;
  return Boolean(user?.id) && message?.author?.id === user.id;
}

const optionsOf = message => new Set(message?.flags?.pf2e?.context?.options ?? []);

/** What a PF2e chat message cost, or null when it isn't an action (damage, saves, plain skill checks, a spell's attack). */
export function messageCost(message, { item = message?.item ?? null, pf2eActions = globalThis.game?.pf2e?.actions } = {}) {
  const flags = message?.flags?.pf2e ?? {};
  const context = flags.context ?? null;
  if (context?.isReroll) return null; // a reroll (Hero Point, fortune) isn't another action
  const options = optionsOf(message);
  if (context?.type === "attack-roll") {
    if (flags.origin?.type === "spell" || options.has("item:type:spell")) return null; // paid for when it was cast
    // A bare spell attack roll (the hero's Spell attack, no spell): not a Strike (testing, Dec 10: it cost an action).
    if ((context.domains ?? []).includes("spell-attack-roll") || options.has("check:statistic:base:base-spellcasting")) return null;
    return { cost: { type: "action", actions: 1 }, attack: true };
  }
  if (context && ["skill-check", "perception-check", "check"].includes(context.type)) {
    const slug = [...options].find(option => option.startsWith("action:"))?.slice(7).split(":")[0];
    if (!slug) return null;
    const action = pf2eActions?.get?.(slug);
    if (!action) return null;
    const traits = [...(action.traits ?? []), ...(context.traits ?? [])].map(trait => String(trait?.name ?? trait));
    return { cost: normalizeCost(action.cost), attack: traits.includes("attack") };
  }
  if (!context && flags.origin?.type === "spell" && flags.casting) {
    const cost = spellCost(item?.system?.time?.value);
    return cost.type === "long" ? null : { cost, attack: false };
  }
  if (!context && item && ["action", "feat"].includes(item.type) && flags.origin) {
    const type = item.system?.actionType?.value;
    if (type === "action") return { cost: { type: "action", actions: Number(item.system?.actions?.value) || 1 }, attack: (item.system?.traits?.value ?? []).includes("attack") };
    if (type === "reaction") return { cost: { type: "reaction", actions: 0, reactions: 1 }, attack: false };
    return null;
  }
  return null;
}

/**
 * A This turn entry for a roll made outside the HUD (Dec 1: Merisiel's Strike from her sheet didn't show there): what it
 * was, what it cost, the attack penalty it was rolled at and its result. Not one to save as a sequence (no HUD action).
 */
export function outsideRecord(actor, message, spent, economy) {
  const item = message?.item ?? null;
  const context = message?.flags?.pf2e?.context ?? {};
  const strike = context.type === "attack-roll";
  const agile = (item?.system?.traits?.value ?? []).includes("agile");
  const step = Math.min(2, Number(economy?.attacks) || 0);
  const blind = message?.blind || context.rollMode === "blindroll" || context.rollMode === "gmroll";
  const outcome = String(context.outcome ?? "").toLowerCase().replace(/[\s_-]/g, "");
  const degree = { criticalfailure: "cf", failure: "f", success: "s", criticalsuccess: "cs" }[outcome] ?? null;
  const total = Number(message?.rolls?.[0]?.total);
  const name = strike ? (globalThis.game?.i18n?.localize?.("ARCHUD.ActionHud.PF2e.Strike") ?? "Strike") : String(item?.name ?? context.title ?? message?.flavor?.replace(/<[^>]*>/g, "").trim() ?? "Action").slice(0, 60);
  return {
    ...actionUndoRecord(actor, { id: "", name }, economy),
    item: strike ? item?.name ?? "" : "", img: item?.img ?? "",
    spent: { actions: spent.cost.type === "action" ? Math.max(0, Number(spent.cost.actions) || 0) : 0, reaction: spent.cost.type === "reaction" },
    attack: Boolean(spent.attack), penalty: spent.attack ? [0, agile ? -4 : -5, agile ? -8 : -10][step] : 0,
    result: !blind && degree ? { degree, total: Number.isFinite(total) ? total : null } : null
  };
}

export function registerSheetSync() {
  Hooks.on("preCreateChatMessage", message => { markMessage(message); });
  Hooks.on("createChatMessage", async message => {
    if (acting > 0 || !setting("countOutsideRolls", true)) return;
    if (!countsHere(message)) return; // the window that rolled counts it, once
    const actor = message.actor ?? null;
    const combat = game.combat;
    const combatant = actor ? combatantForActor(actor, combat) : null;
    if (!combatant || !combat?.started) return;
    let spent = messageCost(message);
    if (!spent) return;
    const ownTurn = combat.combatant?.id === combatant.id;
    // A Strike off your turn is a reaction (Reactive Strike): it spends the reaction, and MAP stays with your turn.
    if (!ownTurn && spent.attack && spent.cost.type === "action") spent = { cost: { type: "reaction", actions: 0, reactions: 1 }, attack: false };
    // Actions only count on the creature's own turn; a reaction counts whenever it's used.
    if (spent.cost.type !== "reaction" && !ownTurn) return;
    const economy = getCombatEconomy(actor, combat);
    const next = economy ? economyAfter(economy, spent.cost, { attack: spent.attack, enforce: false }) : null;
    if (!next) return;
    try {
      await combatant.update({ [`flags.${MODULE_ID}.economy`]: next, ...appendUndoChanges(combatant, outsideRecord(actor, message, spent, economy)) });
    } catch (error) {
      console.warn(`${MODULE_ID} | Couldn't count ${message.flavor ? "a roll" : "a message"} from outside the HUD`, error);
    }
  });
}
