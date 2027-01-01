/**
 * What happens after the composer acts: a Strike's result and the damage it calls for, a weapon's ability toggles, and
 * an area spell's burst, the creatures in it, their saves and what each one takes. Rolls still go through PF2e and post
 * its own chat cards; this only reads them back for the composer.
 */
import { MODULE_ID, number, setting } from "./constants.mjs";
import { composerEvent, findStrike, strikeUsage } from "./execution.mjs";
import { immunitiesWeaknessesResistances } from "./pf2e.mjs";

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const P = key => `ARCHUD.ActionHud.PF2e.${key}`;

export const DEGREES = Object.freeze(["cf", "f", "s", "cs"]);
const OUTCOME_IDS = Object.freeze({ criticalFailure: "cf", failure: "f", success: "s", criticalSuccess: "cs" });
export const degreeId = value => typeof value === "number" ? DEGREES[value] ?? null : OUTCOME_IDS[value] ?? (DEGREES.includes(value) ? value : null);
export const attackLabel = id => L(P(`Result.Attack.${id ?? "none"}`));
export const saveLabel = id => L(P(`Result.Save.${id ?? "none"}`));

/* ---------- Strikes ---------- */

/** The attack as the composer shows it: the total, the d20, and the result PF2e worked out against the target's AC. */
export function strikeResult(roll, message, { variantIndex = 0, token = null } = {}) {
  if (!roll) return null;
  const d20 = roll.dice?.[0]?.total ?? roll.terms?.[0]?.total ?? null;
  return {
    total: number(roll.total), d20, degree: degreeId(roll.degreeOfSuccess ?? message?.flags?.pf2e?.context?.outcome ?? null),
    messageId: message?.id ?? null, checkContext: message?.flags?.pf2e?.context ?? null,
    variantIndex: number(variantIndex), tokenId: token?.id ?? token?.document?.id ?? null,
    rolled: null, damage: null
  };
}

/**
 * A PF2e action's check (Demoralize, Trip, Recall Knowledge) as the composer shows it: the result against the DC and the
 * total. A secret roll stays hidden from players, as PF2e's card does.
 */
export function checkResult(output, { secret = false, isGM = Boolean(globalThis.game?.user?.isGM) } = {}) {
  const entry = (Array.isArray(output) ? output : [output]).find(item => item?.roll || item?.message);
  if (!entry || (secret && !isGM)) return null;
  const roll = entry.roll ?? entry.message?.rolls?.[0] ?? null;
  const context = entry.message?.flags?.pf2e?.context ?? {};
  if (!roll && !context.outcome) return null;
  return {
    total: roll ? number(roll.total) : null, degree: degreeId(entry.outcome ?? roll?.degreeOfSuccess ?? context.outcome ?? null),
    dc: Number.isFinite(Number(context.dc?.value)) ? Number(context.dc.value) : null, secret: Boolean(secret),
    messageId: entry.message?.id ?? null
  };
}

/** Damage the result calls for: a hit rolls Damage, a critical hit rolls Critical; a miss calls for none. */
export function wantedDamage(result) {
  if (!result) return null;
  if (result.degree === "cs") return "critical";
  if (result.degree === "s" || !result.degree) return "damage";
  return null;
}

/** A hit or a critical hit has to be rolled before striking again. */
export const mustRollDamage = result => Boolean(result && ["s", "cs"].includes(result.degree) && !result.rolled);

/** Total and split of a PF2e damage roll: "9 slashing + 4 fire". */
export function damageSummary(roll) {
  if (!roll) return null;
  const parts = new Map();
  for (const instance of roll.instances ?? []) {
    const type = String(instance.type ?? "");
    parts.set(type, (parts.get(type) ?? 0) + number(instance.total));
  }
  const split = [...parts].map(([type, value]) => `${value} ${damageTypeLabel(type)}`.trim()).join(" + ");
  return { total: number(roll.total), split };
}

/** PF2e's damage-type icons (DAMAGE_TYPE_ICONS), for a roll whose instances don't name theirs. */
const DAMAGE_TYPE_ICONS = Object.freeze({ bleed: "droplet", acid: "vial", bludgeoning: "hammer", cold: "snowflake", electricity: "bolt", fire: "fire",
  force: "sparkles", mental: "brain", piercing: "bow-arrow", poison: "spider", slashing: "axe", sonic: "waveform-lines", spirit: "ghost",
  vitality: "sun", void: "skull" });

const plainText = html => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** The breakdown tags PF2e puts in a damage message's flavor ("1d6 Slashing", "Strength +1"); GM-only ones for the GM. */
export function breakdownTags(flavor, isGM = Boolean(globalThis.game?.user?.isGM)) {
  const block = String(flavor ?? "").match(/<div class="tags modifiers"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? "";
  return [...block.matchAll(/<span([^>]*)>([\s\S]*?)<\/span>/gi)]
    .filter(([, attrs]) => isGM || !/data-visibility="gm"/i.test(attrs))
    .map(([, , text]) => plainText(text)).filter(Boolean);
}

/**
 * A damage roll as the result card shows it, like PF2e's chat card: each instance's formula with its type's icon and
 * the dice it rolled, and the breakdown tags from the chat message. Dice and tags follow PF2e's own rule for who may
 * see them.
 */
export async function damageDetail(roll, message = null) {
  if (!roll) return null;
  const isGM = Boolean(globalThis.game?.user?.isGM);
  const showDice = isGM || roll.options?.showBreakdown !== false;
  const instances = [];
  for (const instance of roll.instances?.length ? roll.instances : []) {
    const type = String(instance.type ?? "");
    let formula = "";
    try { formula = plainText(await instance.render?.({ tooltips: false })); } catch { formula = ""; }
    if (!formula) formula = plainText(String(instance.formula ?? "").replace(/\[[^\]]*\]/g, ""));
    const icon = instance.iconClass ?? DAMAGE_TYPE_ICONS[type] ?? null;
    const label = instance.typeLabel ?? (type ? damageTypeLabel(type).replace(/^./, c => c.toUpperCase()) : "");
    const dice = showDice ? (instance.dice ?? []).flatMap(die => (die.results ?? []).filter(result => result.active !== false && !result.discarded)
      .map(result => ({ value: number(result.result), faces: number(die.faces), max: number(result.result) === number(die.faces), min: number(result.result) === 1 }))) : [];
    instances.push({ type, label, icon: icon ? `fa-solid fa-${icon}` : "", persistent: Boolean(instance.persistent), total: number(instance.total), formula, dice });
  }
  return { instances, many: instances.length > 1, tags: message ? breakdownTags(message.flavor, isGM) : [] };
}

/** Run a roll and catch the damage message PF2e posts for it (its flavor has the breakdown tags). */
export function withDamageMessage(work) {
  return withMessage(work, created => created?.flags?.pf2e?.context?.type === "damage-roll");
}

/** Run some work and catch the first chat message it posts that passes `test`. */
export async function withMessage(work, test) {
  let message = null;
  const hooks = globalThis.Hooks;
  const id = hooks?.on?.("createChatMessage", created => {
    if (!message && test(created)) message = created;
  });
  try {
    const output = await work();
    return { output, message };
  } finally {
    if (id !== undefined) hooks?.off?.("createChatMessage", id);
  }
}

/**
 * Whether the player can spend a Hero Point to reroll this check: PF2e's own rule — a character with a Hero Point left,
 * the check not already rerolled, and a message this user may reroll.
 */
export function heroRerollable(messageId, actor) {
  const message = messageId ? globalThis.game?.messages?.get?.(messageId) : null;
  const roller = actor?.type === "familiar" ? actor.master : actor;
  const left = number(roller?.heroPoints?.value ?? roller?.system?.resources?.heroPoints?.value);
  if (!message || roller?.type !== "character" || left <= 0) return null;
  if (message.isRerollable === false || !(message.isAuthor || globalThis.game?.user?.isGM)) return null;
  return { left };
}

/** PF2e's Hero Point reroll of a check's message; resolves to the message PF2e posts in its place. */
export async function rerollWithHeroPoint(messageId) {
  const message = globalThis.game?.messages?.get?.(messageId);
  const Check = globalThis.game?.pf2e?.Check;
  if (!message || typeof Check?.rerollFromMessage !== "function") return null;
  const { message: created } = await withMessage(() => Check.rerollFromMessage(message, { resource: "hero-points" }), entry => Boolean(entry?.flags?.pf2e?.context?.isReroll));
  return created;
}

function damageTypeLabel(type) {
  const key = globalThis.CONFIG?.PF2E?.damageTypes?.[type];
  return key ? L(key).toLowerCase() : type;
}

/** Roll a Strike's damage (or its critical) with the attack's own chat context, as PF2e's chat card buttons do. */
export async function rollStrikeDamage(usage, kind, result) {
  const roll = kind === "critical" ? usage?.critical : usage?.damage;
  if (typeof roll !== "function") return null;
  const params = { event: composerEvent() };
  if (result?.checkContext) params.checkContext = result.checkContext;
  if (Number.isInteger(result?.variantIndex)) params.mapIncreases = Math.min(2, result.variantIndex);
  const output = await roll(params);
  return output && typeof output === "object" ? output : null;
}

/**
 * A Strike used outside the composer (a macro, the plan): a hit rolls its damage and a critical hit its critical damage,
 * with the attack's own context, as the composer does with Auto roll for Strike on hit. Resolves to the damage message.
 */
export async function rollDamageAfterStrike(actor, action, result, selections = {}) {
  if (action?.kind !== "strike" || !result?.success || result.attack === false || !result.output) return null;
  if (selections?.reload || (selections?.aux !== undefined && selections.aux !== "")) return null;
  if (!setting("autoRollStrikeDamage", true)) return null;
  const outcome = strikeResult(result.output, result.message, { variantIndex: result.variantIndex ?? 0 });
  if (outcome?.degree !== "s" && outcome?.degree !== "cs") return null;
  const strike = findStrike(action.ownerActor ?? actor, action);
  if (!strike) return null;
  const { message } = await withDamageMessage(() => rollStrikeDamage(strikeUsage(strike, selections), outcome.degree === "cs" ? "critical" : "damage", outcome));
  return message ?? null;
}

/* ---------- a weapon's abilities: PF2e's roll-option toggles ---------- */

const STRIKE_DOMAINS = new Set(["all", "attack", "attack-roll", "attack-damage", "strike-attack-roll", "strike-damage", "damage"]);
const GLYPH_ACTIONS = Object.freeze({ 1: 1, 2: 2, 3: 3, a: 1, d: 2, t: 3 });
const escape = text => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The toggles the sheet shows above its Strikes that belong to this weapon (its own rule elements), plus any that
 * change every attack or its damage. Labels drop the item's name ("Smoking Sword — Stoke Flames" → "Stoke Flames").
 */
/**
 * A toggle in the "all" domain (a feat's or an effect's) shows on a weapon only when its own item has a rule, switched
 * by it, that changes an attack or its damage. the rogue's Trap Finder ("searching for traps") only changes Perception,
 * saves and AC against traps.
 */
const STRIKE_SELECTOR = /attack|damage|strike/i;
function changesStrikes(actor, toggle) {
  const rules = actor?.items?.get?.(toggle.itemId)?.system?.rules ?? [];
  return rules.some(rule => rule?.key !== "RollOption"
    && [rule?.selector ?? []].flat().some(selector => STRIKE_SELECTOR.test(String(selector)))
    && JSON.stringify(rule?.predicate ?? []).includes(toggle.option));
}

export function weaponToggles(actor, weapon) {
  const toggles = Object.values(actor?.synthetics?.toggles ?? {}).flatMap(domain => Object.values(domain ?? {}));
  // Another weapon's own abilities (the Smoking Sword's Stoke Flames) don't show on this one's composer.
  const otherWeapon = toggle => toggle.itemId && toggle.itemId !== weapon?.id && actor.items?.get?.(toggle.itemId)?.type === "weapon";
  return toggles.filter(toggle => toggle && !toggle.alwaysActive && !otherWeapon(toggle) && (toggle.itemId === weapon?.id || (STRIKE_DOMAINS.has(toggle.domain) && toggle.placement !== "hidden" && (toggle.domain !== "all" || changesStrikes(actor, toggle)))))
    .map(toggle => {
      const item = actor.items?.get?.(toggle.itemId) ?? null;
      const label = String(L(toggle.label ?? "")).replace(new RegExp(`^\\s*${escape(item?.name ?? weapon?.name ?? "")}\\s*[—:–-]\\s*`), "").trim();
      return { domain: toggle.domain, option: toggle.option, itemId: toggle.itemId, label, checked: Boolean(toggle.checked), enabled: toggle.enabled !== false, actions: activationCost(item, label), lasts: activationLasts(item, label) };
    });
}

/** An ability that's also an activation ("Activate—Stoke Flames [one-action]") costs its actions when switched on. */
export function activationCost(item, label) {
  const html = String(item?.system?.description?.value ?? "");
  if (!html || !label) return 0;
  // "Activate—Stoke Flames <glyph>" (newer items) or "<strong>Stoke Flames</strong> <glyph>" (the Beginner Box's).
  const name = escape(label);
  const match = html.match(new RegExp(`Activate[^<]{0,6}?\\s*${name}[\\s\\S]{0,120}?action-glyph[^>]*>\\s*([123adtADT])`, "i"))
    ?? html.match(new RegExp(`>\\s*${name}\\s*<\\/(?:strong|b|h\\d)>\\s*(?:<[^>]+>\\s*)*?<span[^>]*action-glyph[^>]*>\\s*([123adtADT])`, "i"));
  return match ? GLYPH_ACTIONS[match[1].toLowerCase()] ?? 0 : 0;
}

/** "turn" when the ability's own text says it lasts until the end of your turn (Stoke Flames), so the HUD switches it off then. */
export function activationLasts(item, label) {
  const html = String(item?.system?.description?.value ?? "");
  if (!html || !label) return null;
  const at = html.search(new RegExp(`(?:Activate[^<]{0,6}?\\s*)?${escape(label)}`, "i"));
  if (at < 0) return null;
  const rest = html.slice(at + label.length);
  const next = rest.search(/<strong>|<h\d/i);
  const own = next < 0 ? rest : rest.slice(0, next);
  return /until the end of your(?: current)? turn/i.test(own.replace(/<[^>]*>/g, " ")) ? "turn" : null;
}

/* ---------- area spells ---------- */

/** The spell at the rank it's cast at, heightened the way PF2e casts it, and as the variant picked (Heal vs. Living). */
export function spellAtRank(spell, rank, overlay = null) {
  const overlayIds = overlay && spell?.overlays?.has?.(overlay) ? [overlay] : null;
  if (!rank && !overlayIds) return spell;
  try { return spell?.loadVariant?.({ ...(rank ? { castRank: rank } : {}), ...(overlayIds ? { overlayIds } : {}) }) || spell; } catch { return spell; }
}

/** Whether a spell's roll heals: only healing, or healing and damage aimed only at the living (Heal's one action). */
export function spellHeals(spell, tokens = []) {
  const kinds = Object.values(spell?.system?.damage ?? {}).flatMap(entry => [...(entry?.kinds ?? [])]);
  if (!kinds.includes("healing")) return false;
  if (!kinds.includes("damage")) return true;
  return tokens.length > 0 && tokens.every(token => (token.actor ?? token)?.modeOfBeing === "living");
}

/** Damage formulas of a spell at a rank ("6d6 fire"), for the composer's damage tile. */
export async function spellDamageText(spell, rank, overlay = null) {
  try {
    const variant = spellAtRank(spell, rank, overlay);
    const damage = await variant?.getDamage?.({ skipDialog: true });
    const roll = damage?.template?.damage?.roll;
    const instances = roll?.instances ?? [];
    // "1d8+8 vitality": each instance's formula without PF2e's grouping brackets and spaces, then its type.
    const tidy = formula => String(formula ?? "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, "").replace(/^\((.*)\)$/, "$1");
    if (instances.length) return instances.map(instance => `${tidy(instance.head?.formula ?? instance.formula)} ${damageTypeLabel(instance.type)}`.trim()).join(" + ");
    return roll?.formula ? String(roll.formula).replace(/\[([^\]]*)\]/g, " $1").replace(/[{}()]/g, "").trim() : "";
  } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't read ${spell?.name}'s damage`, error);
    return "";
  }
}

/** Place the spell's area as a v14 Template Region, the way PF2e's chat card does. */
export async function placeSpellArea(spell, rank, overlay = null) {
  const variant = spellAtRank(spell, rank, overlay);
  if (!variant?.system?.area || typeof variant.placeTemplate !== "function") return null;
  try { return await variant.placeTemplate(); } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't place ${spell?.name}'s area`, error);
    return null;
  }
}

/** Tokens inside a placed region (Foundry keeps the set up to date as tokens and the region move). */
export function regionTokens(regionId) {
  const region = globalThis.canvas?.scene?.regions?.get?.(regionId);
  return region ? [...(region.tokens ?? [])].map(document => document.object ?? document).filter(token => token?.actor) : [];
}

/** Make those tokens your targets, so PF2e's own card, saves and damage use them too. */
export function targetTokens(tokens) {
  const ids = tokens.map(token => token.id ?? token.document?.id).filter(Boolean);
  try {
    if (typeof globalThis.canvas?.tokens?.setTargets === "function") return globalThis.canvas.tokens.setTargets(ids, { mode: "replace" });
    if (typeof globalThis.game?.user?.updateTokenTargets === "function") return globalThis.game.user.updateTokenTargets(ids);
  } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't target the creatures in the area`, error);
  }
  return null;
}

/**
 * Whether the creature on this token made the roll. Unlinked tokens of one creature share its actor id, so only their
 * token tells them apart; a linked creature is the same one whichever of its tokens (or none) the roll came from.
 */
function rolledBy(message, token) {
  const speaker = message.speaker ?? {};
  return speaker.token === token.id || (!token.actor?.isToken && Boolean(speaker.actor) && speaker.actor === token.actor?.id);
}

/** How the creature on this token did on this message's save against the spell; null when the message is something else. */
export function saveDegree(message, spell, token) {
  const flags = message?.flags?.pf2e;
  if (flags?.context?.type !== "saving-throw" || !rolledBy(message, token)) return null;
  const origin = String(flags.origin?.uuid ?? "");
  if (spell?.id && !origin.includes(spell.id) && flags.origin?.name !== spell.name) return null;
  return degreeId(flags.context.outcome);
}

/** Each target's save against this spell, read from the save rolls in chat (whoever rolled them) since it was cast. */
export function savesFromChat(spell, tokens, since = 0) {
  const results = {};
  const messages = [...(globalThis.game?.messages?.contents ?? globalThis.game?.messages ?? [])].slice(-80);
  for (const message of messages) {
    if (number(message?.timestamp) < since) continue;
    for (const token of tokens) {
      const degree = saveDegree(message, spell, token);
      if (degree) results[token.id] = degree;
    }
  }
  return results;
}

/** Roll a target's save for the GM (or the target's owner) from the composer. */
export async function rollTargetSave(token, saveType, dc, { spell = null, origin = null } = {}) {
  const save = token?.actor?.saves?.[saveType];
  const roll = save?.check?.roll ?? save?.roll;
  if (typeof roll !== "function") return null;
  try { return await roll.call(save.check ?? save, { dc: { value: number(dc) }, item: spell, origin, event: composerEvent() }); } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't roll ${token?.name}'s save`, error);
    return null;
  }
}

/** Roll the spell's damage at its cast rank. */
export async function rollSpellDamage(spell, rank) {
  if (typeof spell?.rollDamage !== "function") return null;
  const target = globalThis.document?.createElement?.("span");
  if (target) target.dataset.castRank = String(rank ?? spell.rank ?? "");
  const event = { ...composerEvent(), target, currentTarget: target };
  try { return await spell.rollDamage(event); } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't roll ${spell?.name}'s damage`, error);
    return null;
  }
}

const MULTIPLIER = Object.freeze({ cs: 0, s: 0.5, f: 1, cf: 2 });

/**
 * What one target takes from a basic save: the roll halved, kept or doubled by its save, then its resistance or
 * weakness to the damage's type. The GM sees resistances; players see the totals before them.
 */
export function damageForTarget(token, roll, degree, { basic = true, showIwr = Boolean(globalThis.game?.user?.isGM) } = {}) {
  if (!roll || !degree) return null;
  const multiplier = basic ? MULTIPLIER[degree] ?? 1 : 1;
  let total = 0;
  const iwr = showIwr && token?.actor ? immunitiesWeaknessesResistances(token.actor) : null;
  for (const instance of roll.instances?.length ? roll.instances : [{ type: "", total: roll.total }]) {
    let value = Math.floor(number(instance.total) * multiplier);
    if (iwr && value > 0) {
      const type = String(instance.type ?? "");
      if (iwr.immunities.some(entry => entry.type === type)) value = 0;
      else {
        value = Math.max(0, value - Math.max(0, ...iwr.resistances.filter(entry => entry.type === type).map(entry => number(entry.value))));
        value += Math.max(0, ...iwr.weaknesses.filter(entry => entry.type === type).map(entry => number(entry.value)));
      }
    }
    total += value;
  }
  return total;
}
