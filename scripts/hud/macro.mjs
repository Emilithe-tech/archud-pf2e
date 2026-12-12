/**
 * Action History → a Foundry macro. The steps picked on the Action History page become a script macro of the player's
 * own, named by them: in their macros, on the first free hotbar slot (so the HUD's Macros tab lists it too), exportable
 * like any macro. With ArcHUD on, running it plays the steps through the HUD, as the plan does (actions spent, MAP,
 * undo). Without ArcHUD it plays them as a plain PF2e macro (`playPlain`, copied into the script): the same Strikes,
 * actions, spells and items, straight through PF2e. Either way: each step with its remembered choices, against the
 * current target, stopping at the first one that can't go, for the selected token's character when every step is one of
 * its own (a macro made on one kobold works on the next), else for the character it was made from.
 */
import { MODULE_ID } from "./constants.mjs";
import { executeHudAction } from "./execution.mjs";
import { rollDamageAfterStrike } from "./outcomes.mjs";
import { discoverHudActions } from "./discovery.mjs";
import { collectSpellData } from "./spells.mjs";
import { chosenCastOption } from "./availability.mjs";

const L = (key, data) => {
  const i18n = globalThis.game?.i18n;
  if (!i18n) return key;
  return data ? i18n.format(key, data) : i18n.localize(key);
};
const M = (key, data) => L(`ARCHUD.ActionHud.Macro.${key}`, data);

/** A step's name as the history shows it: "Strike (Claw)", "Poison Breath". */
export function stepLabel(record, action = null) {
  if (action?.kind === "strike" && !(record?.picks?.reload || record?.picks?.aux)) return `${L("ARCHUD.ActionHud.PF2e.Strike")} (${action.name})`;
  // "Reload Crossbow" already names its weapon; "Sheathe" gets it in brackets.
  return record?.item && !String(record.actionName ?? "").includes(record.item) ? `${record.actionName} (${record.item})` : String(record?.actionName ?? "");
}

/** What the macro keeps: the character it was made from and each step (id, what it's called, its kind, its choices). */
export function macroData(actor, records, actions = [], remembered = {}) {
  const steps = records.filter(record => record?.actionId).map(record => {
    const action = actions.find(entry => entry.id === record.actionId);
    // A Reload or Sheathe keeps that choice; otherwise the choices it was last used with.
    const selections = record.picks ? { ...record.picks } : remembered[record.actionId] ?? {};
    const step = { id: record.actionId, name: action?.name ?? record.actionName ?? "", kind: action?.kind ?? "", label: stepLabel(record, action), selections };
    // A spell's rank and variant, for when it plays without ArcHUD (which works them out from the slots it reads).
    if (action?.kind === "spell") step.cast = { rank: Number(chosenCastOption(action, selections)?.rank) || Number(action.rank) || 1, overlay: selections.overlay ?? "" };
    return step;
  });
  return { actor: actor?.uuid ?? "", steps };
}

/** A step made from one of the character's actions, with the choices it was last used with. */
export function stepOf(action, selections = {}) {
  const step = { id: action.id, name: action.name ?? "", kind: action.kind ?? "", label: stepLabel({ actionName: action.name }, action), selections: { ...selections } };
  if (action.kind === "spell") step.cast = { rank: Number(chosenCastOption(action, selections)?.rank) || Number(action.rank) || 1, overlay: selections.overlay ?? "" };
  return step;
}

/** Move a step from one place to another (dragging a row). Returns where the picked step went. */
export function moveStep(steps, from, to, pick = null) {
  if (from === to || from < 0 || from >= steps.length) return pick;
  const order = steps.map((_, index) => index);
  const [moved] = steps.splice(from, 1);
  order.splice(from, 1);
  const at = Math.max(0, Math.min(steps.length, to));
  steps.splice(at, 0, moved);
  order.splice(at, 0, from);
  return pick === null || pick === undefined ? pick : order.indexOf(pick);
}

/** Save edited steps into the macro: its data and its script, so it plays the new steps with or without ArcHUD. */
export async function saveMacroSteps(macro, steps) {
  const old = macro?.flags?.[MODULE_ID]?.history ?? {};
  const data = { actor: old.actor ?? "", steps: steps.map(step => ({ ...step, label: step.label || step.name, selections: { ...(step.selections ?? {}) } })) };
  await macro.update({ command: macroCommand(data, macro.name), [`flags.${MODULE_ID}.history`]: data });
  return data;
}

/** The macro's name: its steps, in order. */
export const macroName = data => data.steps.map(step => step.label || step.name).join(" + ").slice(0, 120) || "ArcHUD";

/**
 * The macro without ArcHUD: each step as PF2e's own buttons would do it. A Strike rolls at the MAP of the attacks made so far in this
 * macro; a PF2e action (Seek, Trip…) is used with its skill and the current target; a spell is cast at its rank (PF2e takes the slot);
 * an item is used up; an ability is posted as PF2e's hotbar macro would; a macro step runs that macro. A Strike that hits rolls its damage
 * (its critical damage on a critical hit). Stops at the first step that can't go. This function is copied into each macro's script, so it uses nothing but Foundry and PF2e.
 */
export async function playPlain(data, { actor = null, token = null, event = null } = {}) {
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  const warn = text => globalThis.ui?.notifications?.warn?.(text);
  const parts = id => String(id ?? "").split(":");
  const values = collection => Array.from(collection?.values?.() ?? []);
  const find = (who, step) => {
    const [kind, first, second] = parts(step.id);
    if (kind === "strike") {
      const strikes = Array.from(who?.system?.actions ?? []).filter(entry => entry?.type === "strike");
      return strikes.find(entry => entry.item?.id === first && entry.slug === second) ?? strikes.find(entry => entry.slug === second)
        ?? strikes.find(entry => entry.label === step.name) ?? null;
    }
    if (kind === "pf2e") return game.pf2e?.actions?.get?.(first) ?? null;
    if (kind === "macro") return game.macros?.get?.(first) ?? game.macros?.getName?.(step.name) ?? null;
    if (kind === "spell") {
      const collection = who?.spellcasting?.collections?.get?.(first);
      const spell = collection?.get?.(second);
      if (spell) return { entry: collection.entry, spell };
      for (const other of values(who?.spellcasting?.collections)) {
        const named = values(other).find(entry => entry?.name === step.name);
        if (named) return { entry: other.entry, spell: named };
      }
      return null;
    }
    return who?.items?.get?.(first) ?? who?.items?.find?.(item => item.name === step.name) ?? null;
  };
  const owned = who => who && (who.isOwner ?? true);
  const made = data?.actor ? globalThis.fromUuidSync?.(data.actor) ?? null : null;
  const candidates = [actor, token?.actor, made, game.user?.character].filter((who, index, list) => owned(who) && list.indexOf(who) === index);
  let who = null, best = 0;
  for (const candidate of candidates) {
    const count = steps.filter(step => find(candidate, step)).length;
    if (count > best) { who = candidate; best = count; }
    if (count === steps.length) break;
  }
  if (!who) { warn("None of this macro's actions are on a character you own."); return false; }
  const target = Array.from(game.user?.targets ?? [])[0] ?? null;
  const ownToken = token?.actor === who ? token : who.getActiveTokens?.()?.[0] ?? null;
  let attacks = 0;
  for (const step of steps) {
    const found = find(who, step);
    if (!found) { warn(`${who.name} doesn't have ${step.label || step.name}.`); return false; }
    const kind = parts(step.id)[0];
    const picks = step.selections ?? {};
    let done;
    if (kind === "strike") {
      if (picks.aux !== undefined && picks.aux !== "") {
        const aux = found.auxiliaryActions?.[Number(picks.aux)];
        done = aux ? (await aux.execute({ selection: picks.auxSelection || null }), true) : null;
      } else {
        const variants = found.variants ?? [];
        const map = Math.min(attacks, variants.length - 1);
        const variant = variants[map];
        done = variant?.roll ? await variant.roll({ event }) : null;
        attacks += 1;
        const degree = Number(done?.degreeOfSuccess);
        if (degree >= 2) await (degree === 3 ? found.critical : found.damage)?.({ event, mapIncreases: Math.max(0, map) });
      }
    } else if (kind === "pf2e") {
      const options = { actors: [who], event };
      if (target) options.target = target;
      if (picks.statistic) options.statistic = picks.statistic;
      if (picks.variant) options.variant = picks.variant;
      const attack = Array.from(found.traits ?? []).some(trait => (trait?.name ?? trait) === "attack");
      if (attack) { options.multipleAttackPenalty = Math.min(attacks, 2); attacks += 1; }
      done = await found.use(options);
      if (Array.isArray(done) && !done.length) done = null;
    } else if (kind === "spell") {
      const { entry, spell } = found;
      const rank = Number(step.cast?.rank) || Number(spell.rank) || 1;
      const casting = step.cast?.overlay ? spell.loadVariant?.({ overlayIds: [step.cast.overlay], castRank: rank }) ?? spell : spell;
      if (spell.parentItem?.consume) await spell.parentItem.consume();
      else await entry.cast(casting, { rank });
      done = true;
    } else if (kind === "macro") {
      await found.execute({ actor: who, token: ownToken });
      done = true;
    } else if (kind === "consumable") {
      if (found.consume) { await found.consume(); done = true; } else done = null;
    } else {
      done = game.pf2e?.rollItemMacro ? await game.pf2e.rollItemMacro(found.uuid, event) : await found.toMessage?.(event);
    }
    if (done === null || done === undefined || done === false) return false;
  }
  return true;
}

/** The script the macro runs: its steps, then ArcHUD when it's on, else the plain PF2e player above. */
export function macroCommand(data, name = macroName(data)) {
  const title = String(name).replace(/\s+/g, " ");
  return [
    `// ${title}: steps from ArcHUD's Action History (${data.steps.map(step => step.label || step.name).join(", ").replace(/\s+/g, " ")}).`,
    "// With ArcHUD on, they play through the HUD (actions spent, MAP, undo). Without it, as a plain PF2e macro.",
    `const history = ${JSON.stringify(data, null, 2)};`,
    "if (game.arcHud?.runSteps) return game.arcHud.runSteps(history, { actor, token, event: scope?.event });",
    `return (${playPlain.toString()})(history, { actor, token, event: scope?.event });`
  ].join("\n");
}

/** Ask for the macro's name, the steps' names filled in. Null when the player closes it. */
export async function askMacroName(suggested) {
  const Dialog = globalThis.foundry?.applications?.api?.DialogV2;
  if (!Dialog?.prompt) return suggested;
  const value = globalThis.foundry?.utils?.escapeHTML?.(suggested) ?? suggested;
  const name = await Dialog.prompt({
    window: { title: M("NameTitle"), icon: globalThis.CONFIG?.Macro?.sidebarIcon ?? "fa-solid fa-code" },
    content: `<div class="form-group"><label>${M("Name")}</label><input type="text" name="name" value="${value}" autofocus></div>`,
    ok: { label: M("Save"), icon: "fa-solid fa-floppy-disk", callback: (event, button) => button.form.elements.name.value },
    render: (event, dialog) => dialog.element?.querySelector?.("input[name=name]")?.select?.(),
    rejectClose: false
  }).catch(() => null);
  if (name === null || name === undefined) return null;
  return String(name).trim() || suggested;
}

/** Make the macro and put it on the first free hotbar slot. Returns { macro, slot } or null. */
export async function createHistoryMacro(actor, records, { actions = [], remembered = {}, ask = askMacroName } = {}) {
  const game = globalThis.game;
  if (!game?.user?.can?.("MACRO_SCRIPT")) {
    globalThis.ui?.notifications?.warn?.(M("NoPermission"));
    return null;
  }
  const data = macroData(actor, records, actions, remembered);
  if (!data.steps.length) return null;
  const name = await ask(macroName(data));
  if (!name) return null;
  const first = actions.find(entry => entry.id === data.steps[0].id);
  const MacroClass = globalThis.CONFIG?.Macro?.documentClass ?? globalThis.Macro;
  const macro = await MacroClass.create({
    name, type: "script", command: macroCommand(data, name), img: first?.img || "icons/svg/dice-target.svg",
    flags: { [MODULE_ID]: { history: data } }
  });
  if (!macro) return null;
  let slot = null;
  try {
    await game.user.assignHotbarMacro(macro, null);
    slot = Number(Object.entries(game.user.hotbar ?? {}).find(([, id]) => id === macro.id)?.[0]) || null;
  } catch {
    slot = null;  // a full hotbar: the macro is still in the Macros directory
  }
  return { macro, slot };
}

/** Each step's action on this actor: by id, else by kind and name (another creature of the same kind). */
export function resolveSteps(actor, steps, actions = discoverHudActions(actor)) {
  return steps.map(step => actions.find(action => action.id === step.id)
    ?? actions.find(action => action.name === step.name && (!step.kind || action.kind === step.kind)) ?? null);
}

/** The actor's actions, spells included when a step is one. */
export async function actionsFor(actor, steps) {
  const spells = steps.some(step => step.kind === "spell" || String(step.id).startsWith("spell:"));
  return discoverHudActions(actor, { spellData: spells ? await collectSpellData(actor) : [] });
}

/** Who the macro plays for: the selected token's character when it has every step, else the one it was made from. */
export async function macroActor(data, { actor = null, token = null } = {}) {
  const user = globalThis.game?.user;
  const owned = candidate => candidate && (candidate.isOwner ?? candidate.testUserPermission?.(user, "OWNER") ?? true);
  const here = actor ?? token?.actor ?? null;
  const made = data?.actor ? globalThis.fromUuidSync?.(data.actor) ?? null : null;
  const candidates = [here, made, user?.character].filter((entry, index, list) => owned(entry) && list.indexOf(entry) === index);
  let best = null, bestCount = -1;
  for (const candidate of candidates) {
    const found = resolveSteps(candidate, data.steps, await actionsFor(candidate, data.steps)).filter(Boolean).length;
    if (found === data.steps.length) return candidate;
    if (found > bestCount) { best = candidate; bestCount = found; }
  }
  return bestCount > 0 ? best : null;
}

/** Run a macro made from the Action History. */
export async function runSteps(data, scope = {}) {
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  if (!steps.length) return false;
  const actor = await macroActor(data, scope);
  if (!actor) {
    globalThis.ui?.notifications?.warn?.(M("NoActor"));
    return false;
  }
  const actions = resolveSteps(actor, steps, await actionsFor(actor, steps));
  const targetToken = [...(globalThis.game?.user?.targets ?? [])][0] ?? null;
  for (const [index, step] of steps.entries()) {
    const action = actions[index];
    if (!action) {
      globalThis.ui?.notifications?.warn?.(M("Missing", { name: step.label || step.name, actor: actor.name }));
      break;
    }
    const result = await executeHudAction(actor, action.id, { selections: step.selections ?? {}, targetToken, event: scope.event ?? null });
    if (!result?.success) break;
    await rollDamageAfterStrike(actor, action, result, step.selections ?? {});
  }
  globalThis.game?.arcHud?.refresh?.(["main", "hero", "rail"]);
  return true;
}
