/**
 * Spell discovery. PF2e builds its spell lists asynchronously (getSheetData), so
 * the HUD collects them once per render and passes the result down.
 */
import { number } from "./constants.mjs";

const list = value => Array.isArray(value) ? value : value && typeof value[Symbol.iterator] === "function" ? [...value] : [];

/** Parse a PF2e cast time ("2", "reaction", "1 to 3", "1 minute") into an economy cost. */
export function spellCost(time) {
  const raw = String(time ?? "").trim().toLowerCase();
  if (/^[1-3]$/.test(raw)) return { type: "action", actions: Number(raw), min: Number(raw), max: Number(raw), label: raw };
  if (raw === "reaction") return { type: "reaction", actions: 0, reactions: 1, min: 0, max: 0, label: raw };
  if (raw === "free") return { type: "free", actions: 0, min: 0, max: 0, label: raw };
  const range = raw.match(/^([1-3])\s*(?:to|or|-|–)\s*([1-3])$/);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    return { type: "action", actions: min, min, max, variable: true, label: raw };
  }
  return { type: "long", actions: 0, min: 0, max: 0, label: raw || "—" };
}

function groupRank(group, active) {
  if (Number.isFinite(Number(active?.castRank))) return Number(active.castRank);
  if (group?.id === "cantrips") return number(group.maxRank, 1);
  return number(group?.id ?? group?.number, 1);
}

function optionLabel(entry, group, rank, slotIndex, active) {
  const parts = [group?.id === "cantrips" ? `Cantrip (rank ${rank})` : `Rank ${rank}`];
  if (entry.isPrepared && Number.isInteger(slotIndex)) parts.push(`slot ${slotIndex + 1}`);
  if (active?.signature && active?.virtual) parts.push("signature");
  if (active?.expended) parts.push("expended");
  return parts.join(" · ");
}

/**
 * Returns one record per spell per spellcasting entry, each listing the ways it
 * can be cast right now (rank, slot, uses left).
 */
export async function collectSpellData(actor) {
  const spellcasting = actor?.spellcasting;
  if (!spellcasting) return [];
  const records = new Map();
  for (const entry of list(spellcasting)) {
    if (!entry || entry.isRitual || typeof entry.getSheetData !== "function") continue;
    let data;
    try {
      data = await entry.getSheetData();
    } catch (error) {
      console.warn(`archud-pf2e | Could not read spellcasting entry ${entry.name}`, error);
      continue;
    }
    const isFocus = Boolean(entry.isFocusPool);
    for (const group of list(data?.groups)) {
      list(group?.active).forEach((active, slotIndex) => {
        const spell = active?.spell;
        if (!spell) return;
        const key = `spell:${entry.id}:${spell.id}`;
        const rank = groupRank(group, active);
        const isCantrip = Boolean(spell.isCantrip) || group.id === "cantrips";
        const groupUses = group.uses && group.uses.value !== undefined ? { value: number(group.uses.value), max: number(group.uses.max) } : null;
        const innateUses = active.uses && active.uses.max !== undefined ? { value: number(active.uses.value), max: number(active.uses.max) } : null;
        const focusCost = number(spell.system?.cast?.focusPoints, isFocus && !isCantrip ? 1 : 0);
        const focus = actor.system?.resources?.focus;
        const usable = (() => {
          if (active.expended) return false;
          if (isCantrip || spell.atWill) return true;
          if (focusCost > 0) return number(focus?.value) >= focusCost;
          if (innateUses) return innateUses.value > 0;
          if (entry.isSpontaneous && groupUses) return groupUses.value > 0;
          return true;
        })();
        const option = {
          index: 0,
          entryId: entry.id,
          rank,
          slotId: entry.isPrepared && !isCantrip ? slotIndex : null,
          expended: Boolean(active.expended),
          usable,
          uses: innateUses ?? (entry.isSpontaneous ? groupUses : null),
          focusCost,
          signature: Boolean(active.signature && active.virtual),
          label: optionLabel(entry, group, rank, slotIndex, active)
        };
        const record = records.get(key) ?? {
          id: key,
          entryId: entry.id,
          entryName: String(entry.name ?? ""),
          tradition: entry.tradition ?? null,
          category: entry.category ?? (isFocus ? "focus" : entry.isInnate ? "innate" : entry.isSpontaneous ? "spontaneous" : "prepared"),
          spell,
          isCantrip,
          isFocus: focusCost > 0,
          options: []
        };
        // Spontaneous casters see the same spell in several ranks; keep one option per rank.
        if (!record.options.some(existing => existing.rank === option.rank && existing.slotId === option.slotId)) {
          option.index = record.options.length;
          record.options.push(option);
        }
        records.set(key, record);
      });
    }
  }
  return [...records.values()];
}

export function spellSummary(spell) {
  const system = spell?.system ?? {};
  const defense = system.defense?.save?.statistic ?? (spell?.isAttack ? "ac" : null);
  const area = system.area?.value ? `${system.area.value}-foot ${system.area.type ?? "area"}` : "";
  return [
    { label: "Range", value: String(system.range?.value ?? "") },
    { label: "Area", value: area },
    { label: "Targets", value: String(system.target?.value ?? "") },
    { label: "Defense", value: defense ? (defense === "ac" ? "AC (spell attack)" : `${system.defense?.save?.basic ? "basic " : ""}${defense}`) : "" },
    { label: "Duration", value: `${system.duration?.sustained ? "sustained, " : ""}${system.duration?.value ?? ""}`.replace(/,\s*$/, "") }
  ].filter(row => row.value && row.value.trim());
}

const whole = value => Math.max(0, Math.floor(Number(value) || 0));

/** What a cast can use up: its entry's slots, Focus Points, an innate spell's uses and a wand's or staff's charges. */
export function castStock(actor, entry, spell, item = null) {
  const slots = entry?.system?.slots ?? null;
  const original = spell?.original ?? spell;
  return {
    slots: slots ? Object.fromEntries(Object.entries(slots).map(([key, slot]) => [key, {
      value: whole(slot?.value),
      expended: Object.values(slot?.prepared ?? {}).map(prepared => Boolean(prepared?.expended))
    }])) : null,
    focus: whole(actor?.system?.resources?.focus?.value),
    uses: whole(original?.system?.location?.uses?.value),
    charges: whole(item?.system?.uses?.value)
  };
}

/** What a cast used up, from the stock before and after it, with the ids to give it back; null when it used nothing. */
export function castSpent(before, after, ids = {}) {
  const spent = {};
  for (const [key, slot] of Object.entries(before?.slots ?? {})) {
    const now = after?.slots?.[key];
    if (!now) continue;
    if (slot.value > now.value) (spent.slots ??= {})[key] = slot.value - now.value;
    const expended = now.expended.flatMap((on, index) => (on && !slot.expended[index] ? [index] : []));
    if (expended.length) (spent.expended ??= {})[key] = expended;
  }
  for (const key of ["focus", "uses", "charges"]) {
    if (whole(before?.[key]) > whole(after?.[key])) spent[key] = whole(before[key]) - whole(after[key]);
  }
  return Object.keys(spent).length ? { ...ids, ...spent } : null;
}

const plainCopy = value => globalThis.foundry?.utils?.deepClone?.(value) ?? JSON.parse(JSON.stringify(value));

/** Give back what castSpent says a cast used: the slot unexpended, the Focus Point, the use or the charge. */
export async function giveBackCast(actor, cast) {
  if (!actor || !cast) return false;
  const items = actor.items;
  const entry = cast.entryId ? items?.get?.(cast.entryId) : null;
  const changes = {};
  for (const [key, count] of Object.entries(cast.slots ?? {})) {
    const slot = entry?.system?.slots?.[key];
    if (slot) changes[`system.slots.${key}.value`] = Math.min(whole(slot.max) || Infinity, whole(slot.value) + whole(count));
  }
  for (const [key, indexes] of Object.entries(cast.expended ?? {})) {
    const source = entry?._source?.system?.slots?.[key]?.prepared ?? entry?.system?.slots?.[key]?.prepared;
    if (!source) continue;
    const prepared = plainCopy(source);
    for (const index of indexes) if (prepared[index]) prepared[index].expended = false;
    changes[`system.slots.${key}.prepared`] = prepared;
  }
  if (entry && Object.keys(changes).length) await entry.update(changes);
  if (cast.focus) {
    const focus = actor.system?.resources?.focus;
    if (focus) await actor.update({ "system.resources.focus.value": Math.min(whole(focus.max) || Infinity, whole(focus.value) + whole(cast.focus)) });
  }
  if (cast.uses) {
    const spell = items?.get?.(cast.spellId);
    const uses = spell?.system?.location?.uses;
    if (uses) await spell.update({ "system.location.uses.value": Math.min(whole(uses.max) || Infinity, whole(uses.value) + whole(cast.uses)) });
  }
  if (cast.charges) {
    const item = items?.get?.(cast.itemId);
    const uses = item?.system?.uses;
    if (uses) await item.update({ "system.uses.value": Math.min(whole(uses.max) || Infinity, whole(uses.value) + whole(cast.charges)) });
  }
  return true;
}
