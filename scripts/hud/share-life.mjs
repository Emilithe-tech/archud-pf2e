/**
 * Share Life, the 2nd-rank spell: casting it links the target to the caster for 10 minutes.
 *
 * With PF2e Utility Buttons (pf2e-flatcheck-helper) active and its life link automation on, the target gets that
 * module's Share Life effect with the caster as its origin, and that module moves the Hit Points when the target is
 * hurt. Otherwise the target gets ArcHUD's own Share Life effect and ArcHUD splits the damage while PF2e applies it:
 * the target takes half (rounded down) and the caster takes the rest through PF2e's applyDamage, without resistances
 * or weaknesses. The link ends when the target is more than 30 feet from the caster, or once either is at 0 Hit Points.
 */
import { MODULE_ID } from "./constants.mjs";
import { isLeadWindow } from "./windows.mjs";

const SOCKET = `module.${MODULE_ID}`;
export const SHARE_LIFE = "share-life";
export const HELPER = "pf2e-flatcheck-helper";
export const HELPER_EFFECT = `Compendium.${HELPER}.Effects.Item.tMhsUkDth2LcEjlp`;
const CAST = "origin:action:slug:cast-a-spell";
const RANGE = 30;
const ICON = "systems/pf2e/icons/spells/shield-other.webp";
const HP = "system.attributes.hp";

const L = (key, data) => {
  const i18n = globalThis.game?.i18n;
  const full = `ARCHUD.ShareLife.${key}`;
  return data ? i18n?.format?.(full, data) ?? full : i18n?.localize?.(full) ?? full;
};
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]);
const resolve = uuid => (uuid ? globalThis.fromUuidSync?.(uuid) ?? null : null);

const slugOf = item => {
  const slug = item?.slug ?? item?.system?.slug;
  if (slug) return String(slug);
  return String(item?.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
};

/** Whether PF2e Utility Buttons is active with its life link automation on: it then moves the Hit Points. */
export function helperHandles(game = globalThis.game) {
  if (!game?.modules?.get?.(HELPER)?.active) return false;
  try {
    return game.settings.get(HELPER, "lifelink") !== false;
  } catch {
    return false;
  }
}

export const isShareLifeSpell = item => item?.type === "spell" && slugOf(item) === SHARE_LIFE;

/** A creature's Share Life effects (from ArcHUD or PF2e Utility Buttons; both use the slug share-life). */
function linkEffects(actor) {
  const effects = actor?.itemTypes?.effect ?? Array.from(actor?.items ?? []).filter(item => item?.type === "effect");
  return effects.filter(effect => slugOf(effect) === SHARE_LIFE);
}

export const shareLifeEffect = actor => linkEffects(actor)[0] ?? null;

/** The caster a Share Life effect links its creature to. */
export function linkedCaster(effect, find = resolve) {
  const uuid = effect?.system?.context?.origin?.actor ?? effect?.flags?.[MODULE_ID]?.shareLife ?? null;
  return effect?.origin ?? find(uuid);
}

/** The effect a cast gives: PF2e Utility Buttons' when that module handles Share Life, else ArcHUD's own. */
export async function linkEffectData({ caster, casterToken = null, target, targetToken = null, spell = null, helper = helperHandles() }) {
  let data = null;
  if (helper) {
    try {
      data = (await globalThis.fromUuid?.(HELPER_EFFECT))?.toObject?.() ?? null;
    } catch {
      data = null;
    }
  }
  data ??= {
    type: "effect",
    name: spell?.name ?? "Share Life",
    img: spell?.img || ICON,
    system: {
      slug: SHARE_LIFE,
      tokenIcon: { show: true },
      duration: { value: 10, unit: "minutes", expiry: "turn-start", sustained: false },
      description: { value: spell?.system?.description?.value ?? "" }
    }
  };
  delete data._id;
  data.system = {
    ...(data.system ?? {}),
    context: {
      origin: { actor: caster.uuid, token: casterToken?.uuid ?? null, item: spell?.uuid ?? null, spellcasting: null, rollOptions: [] },
      target: { actor: target.uuid, token: targetToken?.uuid ?? null },
      roll: null
    }
  };
  data.flags = { ...(data.flags ?? {}), [MODULE_ID]: { ...(data.flags?.[MODULE_ID] ?? {}), shareLife: caster.uuid } };
  return data;
}

/** Link a creature: any Share Life it has is replaced by this one. */
export async function linkTarget(target, data) {
  const old = linkEffects(target).map(effect => effect.id).filter(Boolean);
  if (old.length) await target.deleteEmbeddedDocuments("Item", old);
  await target.createEmbeddedDocuments("Item", [data]);
  return true;
}

/** Link the caster's target, or have the active GM do it when the caster's user doesn't own the target. */
async function link({ caster, casterToken, target, targetToken, spell }, { game = globalThis.game } = {}) {
  if (target.isOwner) return linkTarget(target, await linkEffectData({ caster, casterToken, target, targetToken, spell }));
  if (!game?.users?.activeGM || !game.socket) return false;
  game.socket.emit(SOCKET, { type: "shareLifeLink", user: game.user?.id, caster: caster.uuid, casterToken: casterToken?.uuid ?? null, target: target.uuid, targetToken: targetToken?.uuid ?? null, spell: spell?.uuid ?? null });
  return true;
}

/**
 * A Share Life card this user just cast: the first creature they target, other than the caster, is linked. A card
 * only posted to chat (not cast) links nobody.
 */
export async function onCast(message, { game = globalThis.game } = {}) {
  if (!message || (message.author?.id ?? message.user?.id) !== game?.user?.id) return false;
  const spell = message.item;
  if (!isShareLifeSpell(spell) || message.rolls?.length) return false;
  const pf2e = message.flags?.pf2e ?? {};
  if (pf2e.context?.type === "damage-taken" || !(pf2e.origin?.rollOptions ?? []).includes(CAST)) return false;
  const caster = message.actor ?? spell.actor ?? null;
  if (!caster) return false;
  const casterToken = message.token ?? caster.getActiveTokens?.(true, true)?.[0] ?? null;
  const targeted = [...(game.user.targets ?? [])].find(token => token?.actor && token.actor.uuid !== caster.uuid) ?? null;
  if (!targeted) return false;
  return link({ caster, casterToken, target: targeted.actor, targetToken: targeted.document ?? null, spell }, { game });
}

/** The token on the scene for an effect's end of the link. */
function tokenOf(actor, uuid) {
  const document = resolve(uuid);
  return document?.object ?? actor?.token?.object ?? actor?.getActiveTokens?.()?.[0] ?? null;
}

/** Distance in feet between two tokens, or null when there is no scene to measure on. */
export function distanceBetween(a, b) {
  if (!a || !b) return null;
  if (typeof a.distanceTo === "function") return Number(a.distanceTo(b));
  const measured = globalThis.canvas?.grid?.measurePath?.([a.center, b.center])?.distance;
  return Number.isFinite(Number(measured)) ? Number(measured) : null;
}

const read = (object, path) => path.split(".").reduce((at, key) => at?.[key], object);
function write(object, path, value) {
  if (path in object) {
    object[path] = value;
    return;
  }
  const keys = path.split(".");
  const last = keys.pop();
  let at = object;
  for (const key of keys) at = at[key] ??= {};
  at[last] = value;
}
const changed = (changes, path) => (path in changes ? changes[path] : read(changes, path));

/**
 * Split damage PF2e is applying to a linked creature (preUpdateActor, on the client applying it). The creature's own
 * update is cut to half the damage (rounded down, from temporary Hit Points first) and what the caster must take is
 * returned; or how the link ended without a split; or null.
 */
export function splitDamage(actor, changes, options, { game = globalThis.game } = {}) {
  // PF2e's applyDamage passes finePowder with damageTaken; a sheet edit or an undo doesn't
  if (!actor || !changes || !options || options.damageUndo || !("finePowder" in options)) return null;
  const total = Math.floor(Number(options.damageTaken) || 0);
  if (total <= 0 || helperHandles(game)) return null;
  if (changed(changes, `${HP}.sp`) !== undefined) return null;
  const effect = shareLifeEffect(actor);
  const caster = effect ? linkedCaster(effect) : null;
  if (!caster || caster.uuid === actor.uuid) return null;
  const distance = distanceBetween(tokenOf(actor, effect.system?.context?.target?.token), tokenOf(caster, effect.system?.context?.origin?.token));
  if (distance !== null && distance > RANGE) return { actor, effect, caster, ended: "far" };
  const hp = actor._source?.system?.attributes?.hp ?? actor.system?.attributes?.hp ?? actor.attributes?.hp ?? {};
  const temp = Math.max(0, Number(hp.temp) || 0);
  const value = Math.max(0, Number(hp.value) || 0);
  const kept = Math.floor(total / 2);
  const fromTemp = Math.min(temp, kept);
  const after = { value: Math.max(0, value - (kept - fromTemp)), temp: temp - fromTemp };
  write(changes, `${HP}.value`, after.value);
  if (changed(changes, `${HP}.temp`) !== undefined || temp !== after.temp) write(changes, `${HP}.temp`, after.temp);
  options.damageTaken = kept;
  return { actor, effect, caster, total, kept, share: total - kept, undo: { value: value - after.value, temp: temp - after.temp }, ended: after.value === 0 ? "zero" : "" };
}

/** The line a split or an ending adds to PF2e's damage card. */
export function splitLine(split) {
  const spell = escape(split.effect?.name ?? "Share Life");
  const caster = escape(split.caster?.name ?? "");
  if (split.ended === "far") return `<p class="archud-share-life">${L("Far", { spell, caster })}</p>`;
  const takes = L("Takes", { spell, caster, damage: split.share });
  return `<p class="archud-share-life">${takes}${split.ended ? ` ${L("Ends", { spell })}` : ""}</p>`;
}

/** PF2e's damage card for the split: a line saying what the caster took, and undo values for what the creature took. */
export function patchCard(document, split) {
  const applied = document?.flags?.pf2e?.appliedDamage;
  const changes = { content: `${document?.content ?? ""}${splitLine(split)}` };
  if (applied?.updates && split.undo) {
    changes["flags.pf2e.appliedDamage.updates"] = applied.updates
      .map(update => (update.path === `${HP}.value` ? { ...update, value: split.undo.value } : update.path === `${HP}.temp` ? { ...update, value: split.undo.temp } : update))
      .filter(update => update.value !== 0);
  }
  document?.updateSource?.(changes);
  return changes;
}

/** Watch for the damage card PF2e posts for this creature, once, to patch it. */
function watchCard(split, hooks = globalThis.Hooks) {
  if (typeof hooks?.on !== "function") return;
  let id = null;
  const stop = () => { if (id !== null) hooks.off?.("preCreateChatMessage", id); id = null; };
  id = hooks.on("preCreateChatMessage", document => {
    const flags = document?.flags?.pf2e;
    if (flags?.context?.type !== "damage-taken" || flags.appliedDamage?.uuid !== split.actor.uuid) return;
    stop();
    patchCard(document, split);
  });
  setTimeout(stop, 10_000);
}

/** The caster's half: PF2e's applyDamage without resistances or weaknesses; the link ends at 0 Hit Points. */
export async function damageCaster({ caster, target, share, effectName = "Share Life" }) {
  const casterToken = tokenOf(caster, linkEffects(target)[0]?.system?.context?.origin?.token)?.document ?? caster.getActiveTokens?.(true, true)?.[0] ?? null;
  if (typeof caster.applyDamage === "function") await caster.applyDamage({ damage: share, token: casterToken, skipIWR: true, breakdown: [effectName] });
  else await caster.update({ [`${HP}.value`]: Math.max(0, (Number(caster.system?.attributes?.hp?.value) || 0) - share) });
  const left = Number(caster.system?.attributes?.hp?.value ?? caster.attributes?.hp?.value);
  if (left === 0) await endLink(target);
}

/** End a creature's link: its Share Life effects go. */
export async function endLink(target) {
  const ids = linkEffects(target).map(effect => effect.id).filter(Boolean);
  if (ids.length && target.isOwner) await target.deleteEmbeddedDocuments("Item", ids);
}

/** After the creature's update: the caster takes the rest (here, or by the active GM), and an ended link goes. */
export async function afterSplit(split, { game = globalThis.game } = {}) {
  if (split.ended !== "far" && split.share > 0) {
    if (split.caster.isOwner) await damageCaster({ caster: split.caster, target: split.actor, share: split.share, effectName: split.effect?.name });
    else game?.socket?.emit?.(SOCKET, { type: "shareLifeDamage", user: game.user?.id, caster: split.caster.uuid, target: split.actor.uuid, share: split.share });
  }
  if (split.ended) await endLink(split.actor);
}

/** The active GM's side: link a target for a caster's user, or give a caster their half. */
export async function hearShareLife(data, { game = globalThis.game, lead = isLeadWindow } = {}) {
  if (!["shareLifeLink", "shareLifeDamage"].includes(data?.type)) return false;
  if (!game?.user?.isGM || game.users?.activeGM?.id !== game.user.id || !lead()) return false;
  const user = game.users.get(data.user);
  const caster = resolve(data.caster);
  const target = resolve(data.target);
  if (!user || !caster || !target) return false;
  if (data.type === "shareLifeLink") {
    if (!caster.testUserPermission?.(user, "OWNER")) return false;
    const spell = resolve(data.spell);
    return linkTarget(target, await linkEffectData({ caster, casterToken: resolve(data.casterToken), target, targetToken: resolve(data.targetToken), spell }));
  }
  // only for a link the target really has to this caster
  const effect = linkEffects(target).find(entry => linkedCaster(entry)?.uuid === caster.uuid);
  const share = Math.floor(Number(data.share) || 0);
  if (!effect || share <= 0 || !target.testUserPermission?.(user, "OWNER")) return false;
  await damageCaster({ caster, target, share, effectName: effect.name });
  return true;
}

export function registerShareLife({ hooks = globalThis.Hooks, game = globalThis.game } = {}) {
  hooks?.on?.("createChatMessage", message => { onCast(message).catch(error => console.warn(`${MODULE_ID} | Share Life`, error)); });
  hooks?.on?.("preUpdateActor", (actor, changes, options) => {
    try {
      const split = splitDamage(actor, changes, options);
      if (!split) return;
      watchCard(split, hooks);
      setTimeout(() => { afterSplit(split).catch(error => console.warn(`${MODULE_ID} | Share Life`, error)); }, 0);
    } catch (error) {
      console.warn(`${MODULE_ID} | Share Life`, error);
    }
  });
  game?.socket?.on?.(SOCKET, data => { hearShareLife(data).catch(error => console.warn(`${MODULE_ID} | Share Life`, error)); });
}
