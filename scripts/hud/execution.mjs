/**
 * The single entry point that runs a HUD action through PF2e's own APIs, then
 * charges the turn economy and records an undo entry.
 */
import { asHud } from "./sheet-sync.mjs";
import { MODULE_ID, setting } from "./constants.mjs";
import { chosenCastOption, evaluateActionAvailability, resolvedCost } from "./availability.mjs";
import { discoverHudActions } from "./discovery.mjs";
import { commandCompanion, economyAfter, ensureCombatEconomy, mapIndex } from "./economy.mjs";
import { commandLine, commandOrder, orderTrait } from "./companion-hud.mjs";
import { bundleEnv, pf2eAction, strikesOf } from "./pf2e.mjs";
import { recordRecentAction } from "./preferences.mjs";
import { askFor, tagCast } from "./save-prompt.mjs";
import { castSpent, castStock, collectSpellData } from "./spells.mjs";
import { actionUndoRecord, appendUndoChanges } from "./undo.mjs";
import { openingBundle, settleAction, storedBundle } from "./bundles.mjs";
import { rechargeOf, rollRecharge } from "./creature.mjs";

const cancelled = { success: false, reason: "Cancelled or did not complete." };

/**
 * The composer stands in for PF2e's Check Modifiers dialog. PF2e reads "skip the dialog" and "roll secretly" from the
 * click event (Shift flips the user's dialog setting, Ctrl rolls blind), so hand it an event that asks for exactly that.
 */
export function composerEvent({ secret = false } = {}) {
  const showsDialog = Boolean(globalThis.game?.user?.settings?.showCheckDialogs ?? true);
  return { type: "click", shiftKey: showsDialog, ctrlKey: Boolean(secret), metaKey: false, altKey: false, currentTarget: null, target: null, preventDefault() {}, stopPropagation() {} };
}

/** A situational bonus or penalty picked in the composer, as a PF2e circumstance modifier. */
export function composerModifiers(selections = {}) {
  const value = Math.trunc(Number(selections.bonus) || 0);
  const Modifier = globalThis.game?.pf2e?.Modifier;
  if (!value || typeof Modifier !== "function") return [];
  return [new Modifier({ slug: "hud-situational", label: globalThis.game?.i18n?.localize?.("ARCHUD.ActionHud.PF2e.Situational") ?? "Situational", modifier: value, type: "circumstance" })];
}

const rollTwiceOf = selections => ["keep-higher", "keep-lower"].includes(selections?.twice) ? selections.twice : undefined;

/** The item an action comes from (the weapon, the spell, the ability), for linking its damage rolls to it. */
function originOf(actor, action) {
  const item = action?.kind === "strike" ? findStrike(actor, action)?.item : actor?.items?.get?.(action?.itemId ?? action?.spellId ?? "");
  return item?.uuid ?? "";
}

export function findStrike(actor, action) {
  const strikes = strikesOf(actor);
  return strikes.find(strike => strike.item?.id === action?.itemId && strike.slug === action?.strikeSlug)
    ?? strikes.find(strike => strike.slug === action?.strikeSlug)
    ?? strikes[action?.strikeIndex] ?? null;
}

/** The usage (wielded, thrown, combination melee) the composer picked. */
export function strikeUsage(strike, selections = {}) {
  const usages = [strike, ...(strike?.altUsages ?? [])].filter(Boolean);
  const index = Number(selections?.usage);
  return usages[Number.isInteger(index) ? index : 0] ?? strike;
}

async function applyStrikeSelections(strike, selections = {}) {
  const weapon = strike?.item;
  if (!weapon) return;
  const toggles = weapon.system?.traits?.toggles;
  if (selections.versatile && toggles?.update && strike.versatileOptions?.length) {
    // Stores "no versatile override" as null, so picking the base damage type clears it.
    const base = weapon.system?.damage?.damageType ?? null;
    const selected = selections.versatile === base ? null : selections.versatile;
    const current = toggles.versatile?.selected ?? null;
    if (selected !== current) await toggles.update({ trait: "versatile", selected });
  }
  if (selections.ammo && strike.ammunition?.compatible?.some(entry => entry.id === selections.ammo) && strike.ammunition?.selected?.id !== selections.ammo) {
    await weapon.update({ system: { selectedAmmoId: selections.ammo } });
  }
}

/** How many actions it takes to reload this weapon (repeating weapons always take 3), or null when it doesn't reload. */
export function reloadActions(strike) {
  const weapon = strike?.item;
  if (!strike?.ammunition?.requiresReload || !weapon) return null;
  if (weapon.system?.traits?.value?.includes?.("repeating")) return 3;
  const value = Number(weapon.reload ?? weapon.system?.reload?.value);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

/** Rounds loaded and the weapon's capacity, read from PF2e's attack ammunition data. */
export function loadedRounds(ammo) {
  const loaded = ammo?.loaded ?? [];
  const capacity = Math.max(0, Number(ammo?.capacity) || 0);
  const count = loaded.reduce((total, entry) => total + Math.max(0, Number(entry.quantity) || 0), 0);
  return { count, capacity, full: capacity > 0 && count >= capacity };
}

/** Two-handed weapons don't offer the one-handed draw, pick-up, retrieve or grip options. */
export function weaponAuxiliaries(strike) {
  const twoHanded = strike?.item?.hands === "2" || strike?.item?.system?.usage?.value === "held-in-two-hands";
  return (strike?.auxiliaryActions ?? []).map((aux, index) => ({ aux, index })).filter(({ aux }) => !(twoHanded && Number(aux.hands) === 1));
}

/** Load one round of the chosen ammunition, the way PF2e's own reload window does, and say so in chat. */
async function reloadWeapon(actor, strike, selections) {
  const weapon = strike.item;
  const ammo = strike.ammunition;
  const { full } = loadedRounds(ammo);
  if (full) return { ...cancelled, reason: "It's already loaded." };
  const chosen = selections.loadAmmo || ammo?.compatible?.[0]?.id;
  const item = chosen ? actor.inventory?.get?.(chosen) ?? actor.items?.get?.(chosen) : null;
  if (!item || !(Number(item.quantity) > 0)) return { ...cancelled, reason: "No ammunition to load." };
  await weapon.attach(item, { quantity: 1, stack: true });
  const actions = reloadActions(strike) ?? 1;
  try {
    const glyph = actions > 0 ? String(actions) : null;
    const render = globalThis.foundry?.applications?.handlebars?.renderTemplate;
    const traits = [{ name: "manipulate", label: globalThis.game?.i18n?.localize?.("PF2E.TraitManipulate") ?? "Manipulate" }];
    const flavor = await render?.("systems/pf2e/templates/chat/action/flavor.hbs", { action: { title: "PF2E.Actions.Interact.Title", subtitle: "PF2E.Actions.Interact.Reload.Title", glyph }, traits });
    const content = await render?.("systems/pf2e/templates/chat/action/content.hbs", { imgPath: weapon.img, message: globalThis.game?.i18n?.format?.("PF2E.Actions.Interact.Reload.Description", { actor: actor.name, weapon: weapon.name, ammo: item.name }) });
    const Message = globalThis.ChatMessage?.implementation ?? globalThis.ChatMessage;
    if (Message?.create && content) {
      const token = actor.getActiveTokens?.(false, true)?.shift?.();
      await Message.create({ content, flavor, speaker: Message.getSpeaker?.({ actor, token }), style: globalThis.CONST?.CHAT_MESSAGE_STYLES?.EMOTE });
    }
  } catch (error) {
    console.warn(`${MODULE_ID} | Reloaded ${weapon.name}, but couldn't post the chat card`, error);
  }
  return { success: true, output: item, cost: { type: "action", actions }, attack: false, label: globalThis.game?.i18n?.format?.("ARCHUD.ActionHud.PF2e.ReloadLabel", { weapon: weapon.name }) ?? `Reload ${weapon.name}` };
}

/** A weapon's draw, grip and sheathe actions cost what PF2e says, not the strike's cost. */
export function auxiliaryAction(actor, action, selections = {}) {
  if (action?.kind !== "strike" || selections?.aux === undefined || selections.aux === "") return null;
  return findStrike(actor, action)?.auxiliaryActions?.[Number(selections.aux)] ?? null;
}

async function runStrike(actor, action, { selections, event, economy }) {
  let strike = findStrike(actor, action);
  if (!strike) return { ...cancelled, reason: "That strike is no longer available." };
  if (selections.reload) return reloadWeapon(actor, strike, selections);
  if (selections.aux !== undefined && selections.aux !== "") {
    const aux = strike.auxiliaryActions?.[Number(selections.aux)];
    if (!aux) return { ...cancelled, reason: "That weapon action is no longer available." };
    await aux.execute({ selection: selections.auxSelection || null });
    return { success: true, output: aux, cost: { type: "action", actions: Number(aux.actions) || 0 }, attack: false, label: aux.label };
  }
  await applyStrikeSelections(strike, selections);
  strike = findStrike(actor, action) ?? strike; // re-read after toggles change derived data
  const usage = strikeUsage(strike, selections);
  const area = ["area-fire", "auto-fire"].includes(usage?.type);
  const requested = Number(selections.variant);
  const variantIndex = area ? 0 : Number.isInteger(requested) && requested >= 0 ? requested : mapIndex(economy);
  const variant = usage?.variants?.[Math.min(variantIndex, (usage?.variants?.length ?? 1) - 1)];
  if (!variant?.roll) return { ...cancelled, reason: "This strike can't be rolled." };
  // Hands the chat card to the roll's callback; the composer keeps its context to roll the damage that follows.
  let message = null;
  const params = { event: composerEvent({ secret: selections.secret }), modifiers: composerModifiers(selections), callback: (_roll, _outcome, posted) => { message = posted ?? null; } };
  const twice = rollTwiceOf(selections);
  if (twice) params.rollTwice = twice;
  const output = await variant.roll(params);
  return output == null ? cancelled : { success: true, output, message, variantIndex: Math.min(variantIndex, (usage?.variants?.length ?? 1) - 1), attack: !area, penalty: area ? 0 : mapPenaltyOf(variant) };
}

async function runItemAction(actor, action, { event }) {
  const item = actor.items?.get?.(action.itemId);
  if (!item) return { ...cancelled, reason: "That ability is no longer on the sheet." };
  const roll = globalThis.game?.pf2e?.rollItemMacro;
  const output = typeof roll === "function" ? await roll(item.uuid, event) : await item.toMessage?.(event);
  if (output == null) return cancelled;
  try {
    await applySelfEffect(actor, item, output?.documentName === "ChatMessage" ? output : null);
  } catch (error) {
    console.warn(`${MODULE_ID} | ${item.name} was used, but its effect couldn't be applied`, error);
  }
  return { success: true, output };
}

/**
 * Apply an action's self-applied effect (Raise a Shield's) the way the Apply Effect button on its chat card does, and
 * mark the card as applied.
 */
export async function applySelfEffect(actor, item, message = null) {
  const uuid = item?.system?.selfEffect?.uuid;
  if (!actor || !uuid || !["action", "feat"].includes(item.type)) return false;
  const effect = await globalThis.fromUuid?.(uuid);
  if (effect?.type !== "effect") return false;
  const valid = effect.constructor?.validTraits ?? {};
  const traits = (item.system.traits?.value ?? []).filter(trait => trait in valid);
  const token = message?.token ?? actor.getActiveTokens?.(true, true)?.[0]?.document ?? null;
  const source = globalThis.foundry.utils.mergeObject(effect.toObject(), {
    _id: null,
    system: {
      context: {
        origin: { actor: actor.uuid, token: token?.uuid ?? null, item: item.uuid, spellcasting: null, rollOptions: item.getOriginData?.()?.rollOptions ?? [] },
        target: { actor: actor.uuid, token: token?.uuid ?? null },
        roll: null
      },
      traits: { value: traits }
    }
  });
  await actor.createEmbeddedDocuments("Item", [source]);
  if (message?.isOwner && typeof message.content === "string" && typeof document !== "undefined") {
    const container = document.createElement("div");
    container.innerHTML = message.content;
    const button = container.querySelector("button[data-action=applyEffect], button[data-action=apply-effect]");
    if (button) {
      const span = document.createElement("span");
      span.classList.add("effect-applied");
      const anchor = effect.toAnchor?.({ attrs: { draggable: "true" } })?.outerHTML ?? effect.name;
      span.innerHTML = globalThis.game?.i18n?.format?.("PF2E.Item.Ability.SelfAppliedEffect.Applied", { effect: anchor }) ?? anchor;
      button.replaceWith(span);
      await message.update({ content: container.innerHTML });
    }
  }
  return true;
}

const RECALL_SKILLS = Object.freeze(["arcana", "crafting", "medicine", "nature", "occultism", "religion", "society"]);
const titleCase = value => String(value ?? "").replace(/(^|[-\s])\w/g, match => match.toUpperCase()).replace(/-/g, " ");

/**
 * The skills an action can roll, with the creature's modifiers; Recall Knowledge's are the knowledge skills and Lores. The
 * skill that identifies the targeted creature is marked only when the GM turns that on, since it gives away the creature's type.
 */
export function statisticOptions(owner, action, target) {
  const isRecall = action?.actionSlug === "recall-knowledge";
  const skills = owner?.skills ?? {};
  const slugs = isRecall ? [...RECALL_SKILLS, ...Object.entries(skills).filter(([, skill]) => skill?.lore).map(([slug]) => slug)] : action?.statistics ?? [];
  const identifying = new Set(target?.type === "npc" ? target.identificationDCs?.skills ?? [] : []);
  return [...new Set(slugs)].map(slug => {
    const statistic = slug === "perception" ? owner?.perception : owner?.getStatistic?.(slug) ?? skills[slug] ?? null;
    const mod = Number(statistic?.mod ?? statistic?.check?.mod);
    return { slug, label: statistic?.label ?? titleCase(slug), mod: Number.isFinite(mod) ? mod : null, suggested: identifying.has(slug) && setting("recallSuggest", false) === true };
  }).filter(option => !isRecall || option.mod !== null);
}

/** The skill used when none is picked: the best suggested one, else the best. */
export function defaultStatistic(options) {
  const best = list => [...list].sort((a, b) => (Number(b.mod) || 0) - (Number(a.mod) || 0))[0];
  return best(options.filter(option => option.suggested)) ?? best(options) ?? null;
}

async function runSystemAction(actor, action, { selections, event, targetToken, economy }) {
  const pf2e = pf2eAction(action.actionSlug);
  if (!pf2e?.use) return { ...cancelled, reason: "PF2e doesn't provide that action." };
  const options = { actors: [actor], event: composerEvent({ secret: selections.secret }) };
  const modifiers = composerModifiers(selections);
  if (modifiers.length) options.modifiers = modifiers;
  if (targetToken) options.target = targetToken;
  if (selections.statistic) options.statistic = selections.statistic;
  // PF2e's Recall Knowledge needs a skill: a step saved without one rolls the default
  else if (action.actionSlug === "recall-knowledge") options.statistic = defaultStatistic(statisticOptions(actor, action, targetToken?.actor))?.slug;
  if (selections.variant) options.variant = selections.variant;
  if (action.attack) options.multipleAttackPenalty = mapIndex(economy);
  // PF2e rolls Recall Knowledge with no DC and leaves the target out of the check, so give it the creature's
  // identification DC and mark the message with the target for the GM's reveal.
  const untag = action.actionSlug === "recall-knowledge" && targetToken?.actor ? tagRecall(targetToken, recallDC(targetToken.actor, options.statistic, actor), options) : null;
  let output;
  try {
    output = await pf2e.use(options);
  } finally {
    untag?.();
  }
  if (Array.isArray(output) && output.length === 0 && (action.statistics?.length || action.attack)) return cancelled;
  return output === false || output === null ? cancelled : { success: true, output };
}

/** The DC to Recall Knowledge about a creature with a skill: a Lore uses the creature's Lore DC, any other skill the standard DC. */
export function recallDC(target, slug, owner) {
  const ids = target?.type === "npc" ? target.identificationDCs : null;
  if (!ids) return null;
  const lore = Boolean(owner?.skills?.[slug]?.lore);
  const dc = Number(lore ? ids.lore?.[0]?.dc ?? ids.standard?.dc : ids.standard?.dc);
  return Number.isFinite(dc) ? dc : null;
}

/**
 * Give the roll its DC and, until the action finishes, mark the Recall Knowledge message this window makes with the
 * target and DC (flags.archud-pf2e.recall). Returns the function that stops listening.
 */
function tagRecall(targetToken, dc, options) {
  if (dc !== null && options.difficultyClass === undefined) options.difficultyClass = { value: dc };
  const hooks = globalThis.Hooks;
  if (typeof hooks?.on !== "function" || typeof hooks?.off !== "function") return null;
  const document = targetToken.document ?? targetToken;
  const target = document?.uuid ?? targetToken.actor?.uuid ?? null;
  if (!target) return null;
  let hookId = hooks.on("preCreateChatMessage", message => {
    const context = message?.flags?.pf2e?.context;
    if (context?.type !== "skill-check") return;
    if (!Array.from(context.options ?? []).some(option => String(option).startsWith("action:recall-knowledge"))) return;
    message.updateSource?.({ [`flags.${MODULE_ID}.recall`]: { target, dc } });
    hooks.off("preCreateChatMessage", hookId);
    hookId = null;
  });
  return () => {
    if (hookId !== null) hooks.off("preCreateChatMessage", hookId);
    hookId = null;
  };
}

/** A spell with variants (Heal's 1, 2 or 3 actions, and the like) cast as the variant the composer picked. */
export function spellVariants(spell) {
  try {
    if (!spell?.hasVariants) return [];
    return (spell.overlays?.overrideVariants ?? [])
      .map(variant => ({ id: [...(variant.appliedOverlays?.values?.() ?? [])][0] ?? variant.id, spell: variant, sort: Number(variant.sort) || 0 }))
      .filter(entry => entry.id)
      .sort((a, b) => a.sort - b.sort);
  } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't read the variants of ${spell?.name}`, error);
    return [];
  }
}

export function spellVariantActions(variant) {
  const time = String(variant?.system?.time?.value ?? "").trim();
  return /^[1-3]$/.test(time) ? Number(time) : null;
}

async function runSpell(actor, action, { selections, areaTokens = null }) {
  const collection = actor.spellcasting?.collections?.get?.(action.entryId);
  const spell = collection?.get?.(action.spellId) ?? actor.items?.get?.(action.spellId);
  if (!collection || !spell) return { ...cancelled, reason: "That spell is no longer prepared or known." };
  const option = chosenCastOption(action, selections);
  if (!option?.usable) return { ...cancelled, reason: "No slot or use left for that spell." };
  const castOptions = { rank: option.rank };
  if (Number.isInteger(option.slotId)) castOptions.slotId = option.slotId;
  const variant = selections.overlay ? spellVariants(spell).find(entry => entry.id === selections.overlay) : null;
  const casting = variant ? spell.loadVariant?.({ overlayIds: [variant.id], castRank: option.rank }) ?? spell : spell;
  const item = spell.parentItem ?? null;
  const before = castStock(actor, collection.entry, spell, item);
  const aimed = areaTokens ?? [...(globalThis.game?.user?.targets ?? [])];
  const stopTagging = tagCast(askFor(actor, collection.entry, casting, option.rank, variant?.id, aimed));
  try {
    if (item?.consume) await item.consume();
    else await collection.entry.cast(casting, castOptions);
  } finally {
    stopTagging();
  }
  // what undoing it gives back
  const cast = castSpent(before, castStock(actor, collection.entry, spell, item), { entryId: action.entryId, spellId: (spell.original ?? spell).id, itemId: item?.id ?? "" });
  const actions = variant ? spellVariantActions(variant.spell) : null;
  return { success: true, output: { spell: casting, rank: option.rank }, ...(actions ? { cost: { type: "action", actions } } : {}), ...(cast ? { record: { cast } } : {}) };
}

async function runConsumable(actor, action) {
  const item = actor.items?.get?.(action.itemId);
  if (!item?.consume) return { ...cancelled, reason: "That item is gone." };
  await item.consume();
  return { success: true, output: item };
}

async function runMacro(actor, action) {
  const macro = globalThis.game?.macros?.get?.(action.macroId);
  if (!macro) return { ...cancelled, reason: "That macro no longer exists." };
  return { success: true, output: await macro.execute({ actor, token: actor.getActiveTokens?.()[0] ?? null }) };
}

async function runProvided(actor, action, context) {
  if (typeof action.execute !== "function") return { ...cancelled, reason: `${action.name} has nothing to run.` };
  const output = await action.execute({ actor, ...context });
  return output === false || output == null ? cancelled : { success: true, output };
}

/** Command a minion: its 2 actions for the turn, and a line in chat saying so. */
async function runCommand(actor, action) {
  const companion = action.companion ?? globalThis.fromUuidSync?.(action.companionUuid) ?? null;
  if (!companion || !await commandCompanion(companion)) return { ...cancelled, reason: action.disabledReason || "That companion can't be commanded now." };
  const ChatMessage = globalThis.ChatMessage;
  const content = `<p>${commandLine(actor, companion).replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[char])}</p>`;
  const message = ChatMessage?.create ? await ChatMessage.create({ speaker: ChatMessage.getSpeaker?.({ actor }), content, flags: { [MODULE_ID]: { command: companion.uuid } } }) : null;
  return { success: true, output: companion, message, record: { command: companion.uuid } };
}

const RUNNERS = {
  command: runCommand,
  strike: runStrike,
  "item-action": runItemAction,
  "system-action": runSystemAction,
  spell: runSpell,
  consumable: runConsumable,
  macro: runMacro
};

/** Look an action up again from live data so stale buttons can't run removed items. */
export async function findHudAction(actor, actionOrId) {
  const id = typeof actionOrId === "object" ? actionOrId?.id : actionOrId;
  if (!actor || !id) return null;
  const spellData = String(id).startsWith("spell:") ? await collectSpellData(actor) : [];
  return discoverHudActions(actor, { spellData }).find(action => action.id === id) ?? (typeof actionOrId === "object" ? actionOrId : null);
}

/**
 * What casting a spell opens: what the creature's passive abilities add to it (a Reaper's free Strike after Create
 * Thrall). Once a round: not again on a turn that has already used it.
 */
export function spellOpening(actor, action, economy = null) {
  const spell = actor?.items?.get?.(action?.spellId);
  const slug = String(spell?.slug ?? spell?.system?.slug ?? spell?.name ?? action?.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const opens = slug ? openingBundle(actor, { slug, name: action.name }) : null;
  if (!opens) return null;
  const used = (economy?.combatant?.flags?.[MODULE_ID]?.undoHistory ?? []).some(record => record?.partOf && record.partOf === opens.name);
  return used ? null : opens;
}

export async function executeHudAction(actor, actionOrId, { selections = {}, targetToken = [...(globalThis.game?.user?.targets ?? [])][0] ?? null, event = null, costOverride = null, toggle = "", areaTokens = null } = {}) {
  const looked = await findHudAction(actor, actionOrId);
  if (!actor || !looked) return { success: false, reason: "That action is no longer available." };
  const picks = selections ?? {};
  const found = commandOrder(actor, looked, picks, targetToken ? [targetToken] : []) ?? looked;
  const aux = auxiliaryAction(actor, found, picks);
  const reloading = found.kind === "strike" && picks.reload ? reloadActions(findStrike(actor, found)) ?? 1 : null;
  const base = aux ? { ...found, name: aux.label ?? found.name, cost: { type: "action", actions: Number(aux.actions) || 0 }, attack: false, canAttack: true, disabled: false }
    : reloading !== null ? { ...found, cost: { type: "action", actions: reloading }, attack: false, canAttack: true, disabled: false } : found;
  // A readied action fires with the creature's reaction instead of its own cost.
  const action = costOverride ? { ...base, cost: { ...costOverride } } : base;
  const availability = evaluateActionAvailability({ actor, action, selections: picks });
  if (!availability.available) {
    globalThis.ui?.notifications?.warn?.(availability.reason);
    return { success: false, reason: availability.reason, availability };
  }

  const economy = await ensureCombatEconomy(actor);
  const runner = RUNNERS[action.kind] ?? runProvided;
  let outcome;
  try {
    outcome = await asHud(() => runner(actor, action, { selections: picks, event, targetToken, economy, areaTokens }));
  } catch (error) {
    console.error(`${MODULE_ID} | ${action.name} failed`, error);
    globalThis.ui?.notifications?.error?.(`${action.name} could not be completed.`);
    return { success: false, reason: error.message, error };
  }
  if (!outcome?.success) return outcome ?? cancelled;

  const asked = costOverride ? { ...costOverride } : outcome.cost ?? resolvedCost(action, picks);
  const attack = outcome.attack ?? Boolean(action.attack);
  const item = action.kind === "item-action" ? actor.items?.get?.(action.itemId) : null;
  // Activities carry actions inside them (Flurry of Blows: two Strikes). What this one holds is paid for with it; what an
  // open one holds costs nothing now.
  const plain = !(picks.reload || (picks.aux !== undefined && picks.aux !== ""));
  // A command's text lists what the creature commanded can do; none of it is the commander's to take.
  const opens = !setting("trackBundles", true) || orderTrait(looked) ? null : item ? openingBundle(actor, { item }) : action.kind === "system-action" && plain ? openingBundle(actor, { slug: action.actionSlug, name: action.name, movement: setting("trackMovement", true) })
    : action.kind === "spell" ? spellOpening(actor, action, economy) : null;
  const settled = economy ? settleAction(economy, { action, selections: picks, cost: asked, attack, opens, degree: rollResult(outcome, false)?.degree ?? "", env: bundleEnv(actor) }) : { cost: asked, attacks: 0, bundle: null, covered: "" };
  const cost = settled.cost;
  if (economy && action.kind !== "macro") {
    const next = { ...economyAfter(economy, cost, { attack: false, enforce: false }), attacks: settled.attacks, bundle: storedBundle(settled.bundle) };
    const record = {
      ...actionUndoRecord(actor, { id: action.id, name: outcome.label ?? (action.kind === "strike" ? globalThis.game?.i18n?.localize?.("ARCHUD.ActionHud.PF2e.Strike") ?? "Strike" : action.name) }, economy),
      item: action.kind === "strike" ? action.name : "", img: action.img ?? "", partOf: settled.covered,
      // used by switching on its toggle in a Strike's abilities (Fracture Mountains): switching it off gives it back
      ...(toggle ? { toggle } : {}),
      spent: { actions: cost?.type === "action" ? Math.max(0, Number(cost.actions) || 0) : 0, reaction: cost?.type === "reaction" },
      attack, penalty: attack ? (Number.isFinite(outcome.penalty) ? outcome.penalty : [0, -5, -10][mapIndex(economy)]) : 0,
      result: rollResult(outcome, Boolean(picks?.secret)),
      messageId: outcome.message?.id ?? "",
      origin: outcome.message?.flags?.pf2e?.origin?.uuid ?? originOf(actor, action)
    };
    // A Reload or a weapon action (Draw, Sheathe…) is the strike's id with a choice: kept, so a macro made from this
    // history does that and not a Strike.
    const weaponPicks = Object.fromEntries(["reload", "loadAmmo", "aux", "auxSelection"].filter(key => picks?.[key] !== undefined && picks[key] !== "").map(key => [key, String(picks[key])]));
    if (weaponPicks.reload || weaponPicks.aux) record.picks = weaponPicks;
    // what undoing it has to take back besides the economy (a Command: the minion's actions)
    if (outcome.record) Object.assign(record, outcome.record);
    try {
      await economy.combatant.update({ [`flags.${MODULE_ID}.economy`]: next, ...appendUndoChanges(economy.combatant, record) });
    } catch (error) {
      console.warn(`${MODULE_ID} | ${action.name} completed, but the turn economy could not be updated`, error);
      globalThis.ui?.notifications?.warn?.("The action went through, but the HUD couldn't update your remaining actions.");
    }
  }
  if (action.kind !== "macro") await recordRecentAction(actor, action.id, picks);
  if (item) await afterItemUse(actor, item, outcome);
  globalThis.game?.arcHud?.refresh?.(["self", "workspace", "economy", "target"]);
  return { success: true, output: outcome.output, message: outcome.message ?? null, variantIndex: outcome.variantIndex ?? null, action, cost, attack };
}

/**
 * What using an ability sets off. Breath of the Dragon: "It didn't do damage automatically. It didn't roll the number
 * of turns"; "it did not ask me to place the cone with the attack - it should of". Its recharge is rolled and its timer
 * started; then, from its chat card, its area is placed and its damage rolled, each the way clicking it on the card
 * would.
 */
async function afterItemUse(actor, item, outcome) {
  try {
    if (rechargeOf(item) && globalThis.game?.combat) await rollRecharge(actor, item);
  } catch (error) {
    console.warn(`${MODULE_ID} | ${item?.name}: couldn't roll its recharge`, error);
  }
  const area = setting("autoPlaceAbilityArea", true);
  const damage = setting("autoRollAbilityDamage", true);
  if (area || damage) void followCard(item, outcome, { area, damage });
}

/** The damage rolls on a card: PF2e's @Damage links. Its recharge roll ("1d4 rounds") is an inline roll too, but not damage. */
export function cardDamageLinks(links) {
  return [...links].filter(link => link.dataset?.damageRoll && !/recharge/i.test(link.dataset.flavor ?? ""));
}

/** One link per different thing a card offers ("30-foot cone" named twice is one area; a cone or a line is two). */
export function distinctLinks(links, key) {
  const seen = new Map();
  for (const link of links) if (!seen.has(key(link))) seen.set(key(link), link);
  return [...seen.values()];
}

/** The ability's card in the chat log, once it is there. */
async function postedCard(item, outcome) {
  const messages = globalThis.game?.messages?.contents ?? [];
  const message = outcome?.output?.id ? outcome.output : messages.findLast?.(entry => entry.isAuthor && !entry.rolls?.length && (entry.flags?.pf2e?.origin?.uuid === item.uuid || entry.item?.id === item.id));
  if (!message?.id) return null;
  for (let tries = 0; tries < 12; tries += 1) {
    const card = globalThis.document?.querySelector?.(`#chat [data-message-id="${message.id}"]`) ?? globalThis.document?.querySelector?.(`[data-message-id="${message.id}"]`);
    if (card) return card;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  return null;
}

/**
 * Place the card's area with PF2e's own link (its shape, its flags), and wait until it is down or called off. PF2e's
 * handler starts the placement without handing back its promise, so it is picked up from the regions layer on the way.
 */
async function placeCardArea(link) {
  const layer = globalThis.canvas?.regions;
  const Click = globalThis.MouseEvent;
  if (!globalThis.canvas?.ready || typeof layer?.placeRegion !== "function" || !Click) return null;
  const original = layer.placeRegion;
  let placing = null;
  layer.placeRegion = function (...args) { placing = original.apply(this, args); return placing; };
  try {
    link.dispatchEvent(new Click("click", { bubbles: true, cancelable: true }));
  } finally {
    if (Object.hasOwn(layer, "placeRegion")) delete layer.placeRegion;
    if (layer.placeRegion !== original) layer.placeRegion = original;
  }
  try { return await placing; } catch { return null; }
}

/** After the card: the area first (a cone or a line is aimed before anything is rolled), then the damage. */
export async function followCard(item, outcome, { area = true, damage = true } = {}) {
  try {
    const card = await postedCard(item, outcome);
    if (!card) return;
    if (area) {
      const areas = distinctLinks(card.querySelectorAll("a[data-effect-area]"), link => `${link.dataset.type}:${link.dataset.distance}:${link.dataset.width ?? ""}`);
      // a cone or a line (Breath of the Dragon before its exemplar is chosen): the player picks on the card
      if (areas.length === 1) await placeCardArea(areas[0]);
    }
    if (damage) {
      const rolls = distinctLinks(cardDamageLinks(card.querySelectorAll("a.inline-roll[data-damage-roll]")), link => link.dataset.formula ?? link.textContent);
      // a table by level, or two options: the player picks
      if (rolls.length !== 1) return;
      // As the HUD's other rolls do, without PF2e's roll dialog: Shift is the system's "the other way round".
      const dialog = Boolean(globalThis.game?.user?.settings?.showDamageDialogs ?? true);
      const Click = globalThis.MouseEvent;
      if (Click) rolls[0].dispatchEvent(new Click("click", { bubbles: true, cancelable: true, shiftKey: dialog }));
      else rolls[0].click();
    }
  } catch (error) {
    console.warn(`${MODULE_ID} | ${item?.name}: couldn't follow up its card`, error);
  }
}

/**
 * What This turn shows for a step: the penalty a Strike was rolled at (from PF2e's variant label, "+10 (MAP -4)"), and
 * the result of its roll; a secret roll keeps its result to itself.
 */
function mapPenaltyOf(variant) {
  const match = String(variant?.label ?? "").match(/MAP\s*([−-]\s*\d+)/i);
  return match ? -Math.abs(Number(match[1].replace(/[−\s]/g, "").replace("-", ""))) : 0;
}
const DEGREE_IDS = ["cf", "f", "s", "cs"];
function degreeIdOf(value) {
  if (Number.isInteger(value)) return DEGREE_IDS[value] ?? null;
  const key = String(value ?? "").toLowerCase().replace(/[\s_-]/g, "");
  return { criticalfailure: "cf", failure: "f", success: "s", criticalsuccess: "cs" }[key] ?? null;
}
function rollResult(outcome, secret) {
  if (secret) return null;
  const output = outcome?.output;
  const entry = Array.isArray(output) ? output.find(item => item?.roll || item?.message) : output;
  const roll = entry?.roll ?? (Number.isFinite(entry?.total) ? entry : null) ?? entry?.message?.rolls?.[0] ?? null;
  const context = (entry?.message ?? outcome?.message)?.flags?.pf2e?.context ?? {};
  const degree = degreeIdOf(entry?.outcome ?? roll?.degreeOfSuccess ?? context.outcome);
  if (!degree) return null;
  return { degree, total: Number.isFinite(Number(roll?.total)) ? Number(roll.total) : null };
}

/** Exposed so macros and other modules can check before acting. */
export function hudEconomyEnforced() {
  return setting("enforceEconomy", true);
}

/**
 * Spend the creature's reaction outside a PF2e roll (Shield Block from a damage card), with an undo entry that gives the
 * reaction back. Out of combat there's nothing to spend.
 */
export async function spendHudReaction(actor, { name = "", img = "" } = {}) {
  const economy = await ensureCombatEconomy(actor);
  if (!economy) return false;
  const next = economyAfter(economy, { type: "reaction", reactions: 1 }, { attack: false, enforce: false });
  const record = { ...actionUndoRecord(actor, { id: "", name }, economy), img, spent: { actions: 0, reaction: true } };
  try {
    await economy.combatant.update({ [`flags.${MODULE_ID}.economy`]: next, ...appendUndoChanges(economy.combatant, record) });
  } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't spend the reaction for ${name}`, error);
    return false;
  }
  globalThis.game?.arcHud?.refresh?.(["self", "workspace", "economy"]);
  return true;
}

/**
 * Spend actions outside a PF2e roll (a weapon ability switched on, like the Smoking Sword's Stoke Flames), with an undo
 * entry like any other HUD action. Out of combat there's nothing to spend.
 */
export async function spendHudActions(actor, { actions = 1, name = "", toggle = "" } = {}) {
  const economy = await ensureCombatEconomy(actor);
  if (!economy || !(Number(actions) > 0)) return false;
  const next = economyAfter(economy, { type: "action", actions: Number(actions) }, { attack: false, enforce: false });
  // `toggle`: the ability switched on, so switching it off gives the actions back (undo.mjs refundToggle)
  const record = { ...actionUndoRecord(actor, { id: "", name }, economy), spent: { actions: Number(actions), reaction: false }, ...(toggle ? { toggle } : {}) };
  try {
    await economy.combatant.update({ [`flags.${MODULE_ID}.economy`]: next, ...appendUndoChanges(economy.combatant, record) });
  } catch (error) {
    console.warn(`${MODULE_ID} | Couldn't spend the actions for ${name}`, error);
    return false;
  }
  globalThis.game?.arcHud?.refresh?.(["self", "workspace", "economy"]);
  return true;
}
