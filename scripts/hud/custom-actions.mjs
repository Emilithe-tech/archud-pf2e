/**
 * The GM's changes to actions: what an action costs (free, 1 to 3 actions, a reaction), what it includes (the actions
 * an activity holds, each with how many and when), how many attacks it counts as for the multiple attack penalty, and
 * who it's for (one character or everyone). Kept in the world setting actionChanges, by the action's slug, with
 * "@<actor id>" for one character's. One character's change comes before everyone's; either comes before what the HUD
 * reads from the rules text (bundles.mjs).
 */
import { MODULE_ID, number, setting } from "./constants.mjs";

export const CHANGE_SETTING = "actionChanges";
export const CHANGE_COSTS = Object.freeze(["free", "1", "2", "3", "reaction"]);
export const CHANGE_WHEN = Object.freeze(["always", "reach", "hit"]);
/** What an activity can be given to include, in the order the editor lists them. */
export const CHANGE_KINDS = Object.freeze(["stride", "step", "leap", "climb", "swim", "fly", "burrow", "strike", "melee-strike", "ranged-strike", "interact",
  "raise-a-shield", "take-cover", "stand", "seek", "hide", "sneak", "recall-knowledge", "demoralize", "feint", "grapple", "shove", "trip", "disarm",
  "reposition", "escape", "tumble-through", "command-an-animal", "spell"]);

/** A kind an include can name: a PF2e action's slug ("stride", "raise-a-shield"), or "move" for the action's own movement. */
const KIND = /^[a-z][a-z0-9-]*$/;
const slugify = text => String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** An action's slug as changes are kept by: an item's slug or name, a PF2e action's slug. */
export const actionSlug = action => slugify(action?.actionSlug || action?.slug || action?.system?.slug || action?.name);
export const changeKey = (slug, actorId = "") => (actorId ? `${slug}@${actorId}` : slug);

/** Every change, by key. */
export function allChanges() {
  const stored = setting(CHANGE_SETTING, {});
  return stored && typeof stored === "object" ? stored : {};
}

/** The change for this creature's action: its own first, then everyone's; null when the action is as PF2e has it. */
export function changeFor(actor, slug) {
  if (!slug) return null;
  const changes = allChanges();
  return (actor?.id ? changes[changeKey(slug, actor.id)] : null) ?? changes[changeKey(slug)] ?? null;
}

/** A change's cost as the HUD's costs are written; null when the change leaves the cost alone. */
export function changeCost(change) {
  const cost = String(change?.cost ?? "");
  if (cost === "free") return { type: "free", actions: 0 };
  if (cost === "reaction") return { type: "reaction", actions: 0, reactions: 1 };
  if (/^[1-3]$/.test(cost)) return { type: "action", actions: Number(cost) };
  return null;
}

/** The cost a creature's action has with the GM's change, or null. */
export const changedCost = (actor, action) => changeCost(changeFor(actor, actionSlug(action)));

/** A change's includes as the parts an activity holds (bundles.mjs credits); null when the change leaves them alone. */
export function changeCredits(change) {
  if (!Array.isArray(change?.includes)) return null;
  return change.includes.filter(row => row && KIND.test(String(row.kind)) && number(row.count) > 0).map(row => {
    const strike = ["strike", "melee-strike", "ranged-strike"].includes(row.kind);
    // "Stride or Climb": the other actions the part can be, kept from PF2e's reading while its first is unchanged
    const also = (Array.isArray(row.also) ? row.also : []).filter(kind => KIND.test(String(kind)));
    const credit = { kinds: [strike ? "strike" : row.kind, ...also], count: Math.min(9, Math.round(number(row.count))) };
    if (row.kind === "melee-strike") credit.only = "melee";
    if (row.kind === "ranged-strike") credit.only = "ranged";
    // "with the Titan's Breaker", kept from PF2e's reading while the part stays a Strike
    if (strike && row.ikon) Object.assign(credit, { ikon: String(row.ikon), ikonName: String(row.ikonName ?? "") });
    if (row.when === "reach") credit.cond = { type: "reach", text: row.text || "If an enemy is in reach" };
    if (row.when === "hit") credit.cond = { type: "result", want: "success", attack: true, text: row.text || "If the Strike hits" };
    return credit;
  });
}

/** How many Strikes the parts hold: what an activity counts as when the GM hasn't said otherwise. */
export const creditStrikes = (credits = []) => credits.filter(credit => credit.kinds?.[0] === "strike").reduce((sum, credit) => sum + number(credit.count), 0);

/** What a change makes of an activity: its parts, and its attacks fixed only when they differ from its Strikes. */
export function changeBundle(change) {
  const credits = changeCredits(change);
  if (!credits) return null;
  const attacks = Math.max(0, Math.round(number(change.attacks)));
  const fixed = attacks !== creditStrikes(credits) ? attacks : 0;
  return { credits, hold: Boolean(change.hold) || fixed > 0, fixedAttacks: fixed };
}

/** The parts an activity holds, back as editor rows. */
export function creditRows(credits = []) {
  return credits.flatMap(credit => {
    const kind = credit.kinds?.[0] ?? "";
    if (!kind) return [];
    const row = kind === "strike" && credit.only === "melee" ? "melee-strike" : kind === "strike" && credit.only === "ranged" ? "ranged-strike" : kind;
    const when = credit.cond?.type === "reach" ? "reach" : credit.cond?.type === "result" && credit.cond.want !== "failure" && credit.cond.want !== "critfail" ? "hit" : "always";
    return [{ kind: row, count: Math.max(1, Math.min(9, number(credit.count, 1))), when, ...(credit.kinds.length > 1 ? { also: credit.kinds.slice(1) } : {}), ...(when !== "always" && credit.cond?.text ? { text: String(credit.cond.text) } : {}), ...(credit.ikon ? { ikon: credit.ikon, ikonName: credit.ikonName ?? "" } : {}) }];
  });
}

/** A cost as the editor's choice. */
export function costChoice(cost) {
  if (cost?.type === "free") return "free";
  if (cost?.type === "reaction") return "reaction";
  const count = number(cost?.actions);
  return count >= 1 && count <= 3 ? String(count) : "1";
}

/** PF2e's reading of an action for the editor: its cost and, for an activity, its parts and attacks. */
export function plainReading(cost, bundle) {
  const credits = bundle?.credits ?? [];
  return { cost, credits, attacks: number(bundle?.fixedAttacks) || creditStrikes(credits), hold: Boolean(bundle?.hold) };
}

/**
 * What the editor starts from: the change already made for this action (its own or everyone's), else the action as the
 * HUD reads it. `read` is that reading (plainReading).
 */
export function changeDraft(actor, action, read = {}) {
  const slug = actionSlug(action);
  const own = actor?.id ? allChanges()[changeKey(slug, actor.id)] : null;
  const change = own ?? allChanges()[changeKey(slug)] ?? null;
  return {
    slug, name: String(action?.name ?? slug), actorId: actor?.id ?? "", actorName: String(actor?.name ?? ""),
    for: change ? (own ? "self" : "all") : "self",
    cost: change?.cost ? String(change.cost) : costChoice(read.cost),
    attacks: Number.isFinite(Number(change?.attacks)) && change?.attacks !== null ? number(change.attacks) : number(read.attacks),
    includes: Array.isArray(change?.includes) ? change.includes.map(row => ({ ...row })) : creditRows(read.credits ?? []),
    hold: change ? Boolean(change.hold) : Boolean(read.hold),
    changed: Boolean(change)
  };
}

/** The change a draft saves. */
export function draftChange(draft) {
  return {
    name: String(draft.name ?? ""), actorName: draft.for === "self" ? String(draft.actorName ?? "") : "",
    cost: CHANGE_COSTS.includes(String(draft.cost)) ? String(draft.cost) : "",
    attacks: Math.max(0, Math.min(4, Math.round(number(draft.attacks)))), hold: Boolean(draft.hold),
    // null: what it includes is left as PF2e has it (a change added in the settings with only its cost)
    includes: !Array.isArray(draft.includes) ? null : draft.includes.filter(row => KIND.test(String(row.kind))).map(row => {
      const when = CHANGE_WHEN.includes(row.when) ? row.when : "always";
      const also = (Array.isArray(row.also) ? row.also : []).filter(kind => KIND.test(String(kind)));
      return { kind: row.kind, count: Math.max(1, Math.min(9, Math.round(number(row.count, 1)))), when, ...(also.length ? { also } : {}), ...(when !== "always" && row.text ? { text: String(row.text) } : {}), ...(row.ikon ? { ikon: String(row.ikon), ikonName: String(row.ikonName ?? "") } : {}) };
    })
  };
}

/**
 * Save a draft as the GM's change. One character's comes before everyone's for them; saving it for everyone drops that
 * character's own, so the newer change is the one they get.
 */
export async function saveChange(draft) {
  if (!globalThis.game?.user?.isGM) return false;
  const next = { ...allChanges(), [draftKey(draft)]: draftChange(draft) };
  if (draft.for === "all" && draft.actorId) delete next[changeKey(draft.slug, draft.actorId)];
  await globalThis.game.settings.set(MODULE_ID, CHANGE_SETTING, next);
  return true;
}

/** Whether a draft says just what PF2e says (`read`: the plain reading), so saving it means no change at all. */
export function sameAsRead(draft, read = {}) {
  const plain = { cost: costChoice(read.cost), attacks: number(read.attacks), includes: creditRows(read.credits ?? []) };
  const clean = value => JSON.stringify({ cost: String(value.cost), attacks: number(value.attacks), includes: draftChange(value).includes });
  return clean(plain) === clean(draft);
}

/** Remove a change (Reset to PF2e, or × on the settings page). */
export async function removeChange(key) {
  if (!globalThis.game?.user?.isGM) return false;
  const next = { ...allChanges() };
  if (!(key in next)) return false;
  delete next[key];
  await globalThis.game.settings.set(MODULE_ID, CHANGE_SETTING, next);
  return true;
}

/** The key a draft saves under. */
export const draftKey = draft => changeKey(draft.slug, draft.for === "self" ? draft.actorId : "");

/** A change's parts in words: "2 Strides, Strike if an enemy is in reach, Raise a Shield". `name(kind, plural)` names a kind. */
export function includesText(includes = [], name, words = {}) {
  return includes.map(row => {
    const count = Math.max(1, number(row.count, 1));
    const kinds = [row.kind, ...(row.also ?? [])].map(kind => name(kind, count > 1));
    const what = `${count > 1 ? `${count} ` : ""}${kinds.join(` ${words.or ?? "or"} `)}`;
    const when = row.when === "always" ? "" : String(row.text || words[row.when] || "");
    return when ? `${what} ${when.charAt(0).toLowerCase()}${when.slice(1)}` : what;
  }).join(", ");
}

/** The settings page's list: every change, by action name then who it's for. */
export function changeRows(changes = allChanges()) {
  return Object.entries(changes).map(([key, change]) => {
    const [slug, actorId = ""] = key.split("@");
    return { key, slug, actorId, change };
  }).sort((a, b) => String(a.change.name || a.slug).localeCompare(String(b.change.name || b.slug)) || a.actorId.localeCompare(b.actorId));
}

/**
 * Save a draft from an editor: as a change, or, when it says just what PF2e says, by removing the change (one
 * character's is kept as PF2e's when everyone else has a change of their own).
 */
export async function applyDraft(draft, read = {}) {
  const others = draft.for === "self" && allChanges()[changeKey(draft.slug)];
  if (sameAsRead(draft, read) && !others) {
    await removeChange(draftKey(draft));
    if (draft.for === "all" && draft.actorId) await removeChange(changeKey(draft.slug, draft.actorId));
    return true;
  }
  return saveChange(draft);
}

/** A draft put back to PF2e's reading; who it's for is kept. */
export const resetDraft = (draft, read = {}) => ({
  ...draft, cost: costChoice(read.cost), attacks: number(read.attacks), includes: creditRows(read.credits ?? []), hold: Boolean(read.hold)
});

/** A draft's value changed from an editor: cost or who it's for, a part's kind, when or count, or the attacks. */
export function editDraft(draft, { field, index = -1, value }) {
  const next = { ...draft, includes: Array.isArray(draft.includes) ? draft.includes.map(row => ({ ...row })) : null };
  const row = next.includes?.[index];
  if (field === "cost" && (CHANGE_COSTS.includes(String(value)) || (value === "" && draft.settings))) next.cost = String(value);
  if (field === "for" && ["self", "all"].includes(value)) next.for = value;
  if (field === "attacks") next.attacks = Math.max(0, Math.min(4, Math.round(number(value))));
  if (row && field === "kind" && KIND.test(String(value)) && value !== row.kind) {
    next.includes[index] = { kind: value, count: row.count, when: row.when };
  }
  if (row && field === "when" && CHANGE_WHEN.includes(value) && value !== row.when) {
    next.includes[index] = { ...row, when: value };
    delete next.includes[index].text;
  }
  if (row && field === "count") row.count = Math.max(1, Math.min(9, Math.round(number(value, 1))));
  if (field === "add") next.includes = [...(next.includes ?? []), { kind: CHANGE_KINDS[0], count: 1, when: "always" }];
  if (row && field === "remove") next.includes.splice(index, 1);
  return next;
}

/** A saved change, as the settings page's editor starts from it. */
export function storedDraft(key, change = {}) {
  const [slug, actorId = ""] = String(key).split("@");
  return {
    key, slug, actorId, actorName: String(change.actorName ?? ""), name: String(change.name || slug), for: actorId ? "self" : "all",
    cost: String(change.cost ?? ""), attacks: number(change.attacks), hold: Boolean(change.hold),
    includes: Array.isArray(change.includes) ? change.includes.map(row => ({ ...row })) : null, settings: true
  };
}

/** A new change from the settings page: named by the GM, for everyone, with its cost and parts left as PF2e has them. */
export const newDraft = () => ({ key: "", slug: "", actorId: "", actorName: "", name: "", for: "all", cost: "", attacks: 0, hold: false, includes: null, settings: true, fresh: true });

/** Save the settings page's draft; a change moved to someone else (For) leaves its old key. */
export async function saveStoredDraft(draft) {
  const slug = draft.fresh ? slugify(draft.name) : draft.slug;
  if (!slug) return false;
  const next = { ...draft, slug };
  const saved = await saveChange(next);
  if (saved && draft.key && draft.key !== draftKey(next)) await removeChange(draft.key);
  return saved;
}
