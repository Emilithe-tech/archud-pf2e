/**
 * How the Action HUD sorts PF2e actions into the rail's tabs, the timing filter, and the card kinds.
 * Same shape as Veilrunner's hud-catalog (tabs, filter, kind label), with PF2e's categories.
 */

export const HUD_TABS = Object.freeze([
  Object.freeze({ id: "favorites", icon: "fa-solid fa-star" }),
  Object.freeze({ id: "saved", icon: "fa-solid fa-bookmark" }),
  Object.freeze({ id: "strikes", icon: "fa-solid fa-hand-fist" }),
  Object.freeze({ id: "basic", icon: "fa-solid fa-person-walking" }),
  Object.freeze({ id: "skills", icon: "fa-solid fa-dice-d20" }),
  Object.freeze({ id: "proficiencies", icon: "fa-solid fa-graduation-cap" }),
  Object.freeze({ id: "feats", icon: "fa-solid fa-medal" }),
  Object.freeze({ id: "spells", icon: "fa-solid fa-wand-magic-sparkles" }),
  Object.freeze({ id: "items", icon: "fa-solid fa-flask" }),
  Object.freeze({ id: "companions", icon: "fa-solid fa-paw" }),
  Object.freeze({ id: "macros", icon: "fa-solid fa-terminal" })
]);

/** Tabs whose search bar is always open, with no Action / Reaction / Free filter (Dec 7, Emily: "remove the filter for action reaction
 * and free just have it be a open search bar for macros", then "same thing with items - skills & Feats - open search bar"). */
export const OPEN_SEARCH_TABS = Object.freeze(["skills", "feats", "items", "macros"]);

export const HUD_TIMING_FILTERS = Object.freeze(["all", "actions", "reactions", "free"]);

const isMacro = action => action?.kind === "macro" || String(action?.id ?? "").startsWith("macro:");

/** The tab an action lives in. */
export function hudTabOf(action) {
  if (isMacro(action)) return "macros";
  if (action?.actorUuid) return "companions";
  switch (action?.kind) {
    case "strike": return "strikes";
    case "spell": return "spells";
    case "consumable": return "items";
    case "item-action": return "feats";
    case "system-action": return action.section === "skill" ? "skills" : "basic";
    default: return "basic";
  }
}

/** What a character's All tab lists: its own Strikes, feats, PF2e's basic and skill actions, spells and items. */
export const ALL_CATS = Object.freeze(["strikes", "actions", "reactions", "basic", "skills", "spells", "items"]);
export function allCatOf(action) {
  if (isMacro(action) || action?.actorUuid) return "";
  switch (action?.kind) {
    case "strike": return "strikes";
    case "spell": return "spells";
    case "consumable": return "items";
    case "item-action": return action?.cost?.type === "reaction" ? "reactions" : action?.cost?.type === "passive" ? "" : "actions";
    case "system-action": return action.section === "skill" ? "skills" : "basic";
    default: return "";
  }
}
export const allActions = actions => (actions ?? []).filter(action => allCatOf(action));

/** When an action is used: passive, reaction, free or action. */
export function hudTimingOf(action) {
  const type = action?.cost?.type ?? "action";
  if (type === "passive") return "passive";
  if (type === "reaction") return "reaction";
  if (type === "free") return "free";
  return "action";
}

export function matchesTimingFilter(action, filter = "all") {
  const timing = hudTimingOf(action);
  if (timing === "passive") return false;
  if (filter === "actions") return timing === "action";
  if (filter === "reactions") return timing === "reaction";
  if (filter === "free") return timing === "free";
  return true;
}

/** The card's kind, which sets its colour stripe and label. Reuses Veilrunner's kind names so its stylesheet applies. */
export function hudKindOf(action) {
  if (isMacro(action)) return "macro";
  if (hudTimingOf(action) === "reaction") return "reaction";
  switch (action?.kind) {
    case "strike": return "weapon";
    case "spell": return "magic";
    case "consumable": return "consumable";
    case "item-action": return "ability";
    case "system-action": return action.section === "skill" ? "skill" : "action";
    default: return "action";
  }
}

/** Spells sort cantrips first, then by rank, then focus spells. */
export function spellGroupOf(action) {
  if (action?.isCantrip) return "cantrip";
  if (action?.isFocus) return "focus";
  return `rank-${Math.max(1, Number(action?.rank) || 1)}`;
}

export function spellGroupOrder(group) {
  if (group === "cantrip") return 0;
  if (group === "focus") return 11;
  return Number(String(group).slice(5)) || 1;
}

/** The spell groups an actor has, in order, for the Spells tab's filter row. */
export function spellGroups(actions) {
  const groups = new Set(actions.filter(action => hudTabOf(action) === "spells").map(spellGroupOf));
  return [...groups].sort((a, b) => spellGroupOrder(a) - spellGroupOrder(b));
}

export function isRecallKnowledgeAction(action) {
  return action?.actionSlug === "recall-knowledge";
}

/** Favorites' filter (Dec 7, Emily: "favorites should update based off (recent) or favorited - example has strikes and skills"). */
export const FAVORITE_FILTERS = Object.freeze(["all", "recent", "favorited"]);

/** Actions in one tab, filtered by timing (or, on Favorites, by recent / favorited) and an optional search inside that tab. */
export function hudTabActions(actions, { tab = "favorites", timing = "all", favorite = "all", spellRank = "all", query = "", pins = [], recent = [] } = {}) {
  const needle = String(query ?? "").trim().toLowerCase();
  const favorites = tab === "favorites";
  let inTab;
  if (favorites) {
    // Favorited (pinned) first, then what was used last; before anything has been used, the ready Strikes stand in for Recent.
    const pinned = pins.map(id => actions.find(action => action.id === id)).filter(Boolean);
    const used = recent.map(id => actions.find(action => action.id === id)).filter(Boolean);
    const lately = used.length ? used : actions.filter(action => action.kind === "strike" && action.ready && action.canAttack !== false && !action.actorUuid);
    inTab = favorite === "favorited" ? pinned : favorite === "recent" ? lately : [...pinned, ...lately];
  } else inTab = actions.filter(action => hudTabOf(action) === tab);
  const spells = tab === "spells";
  const listed = [...new Map(inTab.map(action => [action.id, action])).values()]
    .filter(action => isMacro(action) || spells || favorites || matchesTimingFilter(action, timing))
    .filter(action => !spells || spellRank === "all" || spellGroupOf(action) === spellRank)
    .filter(action => !needle || [action.name, action.category, action.summary, ...(action.tags ?? [])].join(" ").toLowerCase().includes(needle));
  if (spells) return listed.map((action, index) => ({ action, index }))
    .sort((a, b) => (spellGroupOrder(spellGroupOf(a.action)) - spellGroupOrder(spellGroupOf(b.action))) || (a.index - b.index))
    .map(entry => entry.action);
  return listed;
}
