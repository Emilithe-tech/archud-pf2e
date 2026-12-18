/**
 * Rolls made outside the HUD (the character sheet, PF2e's chat cards, macros) spend the turn's actions and advance MAP
 * too, so the HUD's count stays right. Read from the chat message PF2e posts: a Strike's attack roll, a PF2e action's
 * check ("action:trip"), a spell's cast card, or an action or feat posted to chat. The HUD's own actions are counted
 * when it runs them, so messages made while the HUD is acting are skipped. Activities settle against the turn's held
 * actions as they do from the HUD: one posted to chat holds what its text gives, and a held action rolled from the sheet
 * costs nothing.
 */
import { openingBundle, settleAction, storedBundle } from "./bundles.mjs";
import { orderTrait } from "./companions.mjs";
import { MODULE_ID, setting } from "./constants.mjs";
import { normalizeCost } from "./discovery.mjs";
import { changedCost } from "./custom-actions.mjs";
import { combatantForActor, economyAfter, getCombatEconomy } from "./economy.mjs";
import { actionUndoRecord, appendUndoChanges } from "./undo.mjs";
import { spellCost } from "./spells.mjs";
import { bundleEnv } from "./pf2e.mjs";
import { WINDOW_ID } from "./windows.mjs";

let acting = 0;

/** This window. The same user can have Foundry open twice. */
const SESSION = WINDOW_ID;

/** Whether the HUD is running an action now (and for a moment after). */
export const hudActing = () => acting > 0;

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
    // A bare spell attack roll (the hero's Spell attack, no spell): not a Strike.
    if ((context.domains ?? []).includes("spell-attack-roll") || options.has("check:statistic:base:base-spellcasting")) return null;
    return { cost: { type: "action", actions: 1 }, attack: true };
  }
  if (context && ["skill-check", "perception-check", "check"].includes(context.type)) {
    const slug = [...options].find(option => option.startsWith("action:"))?.slice(7).split(":")[0];
    if (!slug) return null;
    const action = pf2eActions?.get?.(slug);
    if (!action) return null;
    const traits = [...(action.traits ?? []), ...(context.traits ?? [])].map(trait => String(trait?.name ?? trait));
    return { cost: changedCost(message?.actor, { actionSlug: slug }) ?? normalizeCost(action.cost), attack: traits.includes("attack") };
  }
  if (!context && flags.origin?.type === "spell" && flags.casting) {
    const cost = spellCost(item?.system?.time?.value);
    return cost.type === "long" ? null : { cost, attack: false };
  }
  if (!context && item && ["action", "feat"].includes(item.type) && flags.origin) {
    const changed = changedCost(item.actor ?? message?.actor, item);
    if (changed) return { cost: changed, attack: (item.system?.traits?.value ?? []).includes("attack") };
    const type = item.system?.actionType?.value;
    if (type === "action") return { cost: { type: "action", actions: Number(item.system?.actions?.value) || 1 }, attack: (item.system?.traits?.value ?? []).includes("attack") };
    if (type === "reaction") return { cost: { type: "reaction", actions: 0, reactions: 1 }, attack: false };
    return null;
  }
  return null;
}

const DEGREES = Object.freeze({ criticalfailure: "cf", failure: "f", success: "s", criticalsuccess: "cs" });
const degreeOf = context => DEGREES[String(context?.outcome ?? "").toLowerCase().replace(/[\s_-]/g, "")] ?? null;

/**
 * The message as the HUD action it stands for, so a bundle can tell whether it holds it: a Strike (melee or not, as the
 * HUD's Strike cards say), a PF2e action by slug, a spell, or an action or feat by name.
 */
export function outsideAction(message, { item = message?.item ?? null } = {}) {
  const flags = message?.flags?.pf2e ?? {};
  const context = flags.context ?? null;
  const traits = [...(item?.system?.traits?.value ?? [])];
  // its weapon's other tags: a Strike with an exemplar's ikon
  if (context?.type === "attack-roll") return { kind: "strike", traits, melee: item?.isRanged ? false : item?.isMelee !== false, tags: [...(item?.system?.traits?.otherTags ?? [])] };
  if (context && ["skill-check", "perception-check", "check"].includes(context.type)) {
    const slug = [...optionsOf(message)].find(option => option.startsWith("action:"))?.slice(7).split(":")[0];
    return slug ? { kind: "system-action", actionSlug: slug, name: String(context.title ?? slug), traits: [...(context.traits ?? []).map(trait => String(trait?.name ?? trait))] } : null;
  }
  if (!context && flags.origin?.type === "spell") return { kind: "spell", traits };
  if (!context && item && ["action", "feat"].includes(item.type)) return { kind: "item-action", name: String(item.name ?? ""), slug: String(item.slug ?? item.system?.slug ?? ""), traits };
  return null;
}

/**
 * What a roll from outside the HUD comes to against the turn's economy: what it costs once the open activity has paid
 * for what it holds, the economy after it, and the activity it opens itself (none for a command: what its text lists is
 * the commanded creature's). Null when it can't be paid.
 */
export function outsideSettlement(actor, economy, message, spent, { track = true, movement = true, env = null } = {}) {
  if (!economy || !spent) return null;
  const item = message?.item ?? null;
  const action = outsideAction(message, { item });
  const opens = !track || !action || orderTrait(action) ? null
    : action.kind === "item-action" ? openingBundle(actor, { item })
    : action.kind === "system-action" ? openingBundle(actor, { slug: action.actionSlug, name: action.name, movement })
    : null;
  const settled = track && action
    ? settleAction(economy, { action, cost: spent.cost, attack: spent.attack, opens, degree: degreeOf(message?.flags?.pf2e?.context) ?? "", env })
    : null;
  if (!settled) {
    const next = economyAfter(economy, spent.cost, { attack: spent.attack, enforce: false });
    return next ? { next, spent, covered: "" } : null;
  }
  const after = economyAfter(economy, settled.cost, { attack: false, enforce: false });
  if (!after) return null;
  return { next: { ...after, attacks: settled.attacks, bundle: storedBundle(settled.bundle) }, spent: { ...spent, cost: settled.cost }, covered: settled.covered };
}

/**
 * A This turn entry for a roll made outside the HUD: what it was, what it cost, the attack penalty it was rolled at and
 * its result. Not one to save as a sequence (no HUD action).
 */
export function outsideRecord(actor, message, spent, economy) {
  const item = message?.item ?? null;
  const context = message?.flags?.pf2e?.context ?? {};
  const strike = context.type === "attack-roll";
  const agile = (item?.system?.traits?.value ?? []).includes("agile");
  const step = Math.min(2, Number(economy?.attacks) || 0);
  const blind = message?.blind || context.rollMode === "blindroll" || context.rollMode === "gmroll";
  const degree = degreeOf(context);
  const total = Number(message?.rolls?.[0]?.total);
  const name = strike ? (globalThis.game?.i18n?.localize?.("ARCHUD.ActionHud.PF2e.Strike") ?? "Strike") : String(item?.name ?? context.title ?? message?.flavor?.replace(/<[^>]*>/g, "").trim() ?? "Action").slice(0, 60);
  return {
    ...actionUndoRecord(actor, { id: "", name }, economy),
    item: strike ? item?.name ?? "" : "", img: item?.img ?? "",
    spent: { actions: spent.cost.type === "action" ? Math.max(0, Number(spent.cost.actions) || 0) : 0, reaction: spent.cost.type === "reaction" },
    attack: Boolean(spent.attack), penalty: spent.attack ? [0, agile ? -4 : -5, agile ? -8 : -10][step] : 0,
    result: !blind && degree ? { degree, total: Number.isFinite(total) ? total : null } : null,
    messageId: message?.id ?? "", origin: item?.uuid ?? ""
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
    const settled = outsideSettlement(actor, economy, message, spent, { track: setting("trackBundles", true), movement: setting("trackMovement", true), env: bundleEnv(actor) });
    if (!settled) return;
    const record = { ...outsideRecord(actor, message, settled.spent, economy), partOf: settled.covered };
    try {
      await combatant.update({ [`flags.${MODULE_ID}.economy`]: settled.next, ...appendUndoChanges(combatant, record) });
    } catch (error) {
      console.warn(`${MODULE_ID} | Couldn't count ${message.flavor ? "a roll" : "a message"} from outside the HUD`, error);
    }
  });
}
