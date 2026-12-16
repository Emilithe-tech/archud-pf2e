/**
 * Companions on the HUD. On the master's HUD: a button in the rail for each companion on the scene (its face and the
 * actions it has left; a click opens its HUD) and, for each minion, a Command card (1 of the master's actions) that gives
 * it its 2 actions and opens its HUD. On a companion's HUD: its master's face in the rail to go back, and Command or
 * Back to the master where End Turn is.
 */
import { companionKind, companionsOf, orderTrait, seatKey, traitsOf } from "./companions.mjs";

export { orderTrait };
import { combatantForActor, getCombatEconomy } from "./economy.mjs";

const L = (key, fallback = key) => {
  const text = globalThis.game?.i18n?.localize?.(key);
  return text && text !== key ? text : fallback;
};
const F = (key, data, fallback) => {
  const text = globalThis.game?.i18n?.format?.(key, data);
  if (text && text !== key) return text;
  return String(fallback ?? key).replace(/\{(\w+)\}/g, (_, name) => String(data?.[name] ?? ""));
};
const K = name => `ARCHUD.ActionHud.Companion.${name}`;

const DEFAULT_ART = /^(icons\/svg\/|systems\/pf2e\/icons\/default-icons\/)/;

/** The creature's token on this scene, as a placeable. */
export function tokenOf(actor) {
  if (!actor) return null;
  return actor.token?.object ?? actor.getActiveTokens?.(false, false)?.[0] ?? null;
}

/** A face for the rail: the creature's portrait, else its token's art. */
export function faceOf(actor) {
  const img = String(actor?.img ?? "");
  if (img && !DEFAULT_ART.test(img)) return img;
  return String(tokenOf(actor)?.document?.texture?.src ?? actor?.prototypeToken?.texture?.src ?? img);
}

const canControl = actor => Boolean(globalThis.game?.user?.isGM || actor?.isOwner);

/**
 * The Command card for each of a master's minions on the scene: 1 of the master's actions; it gives the minion its 2
 * actions for the turn. Greyed once the minion is commanded.
 */
export function commandActions(master, { combat = globalThis.game?.combat, tokens } = {}) {
  if (!master || !combat || combatantForActor(master, combat)?.isSeat) return [];
  return companionsOf(master, { combat, ...(tokens ? { tokens } : {}) })
    .filter(companion => companionKind(companion) === "minion" && canControl(companion))
    .map(companion => {
      const economy = getCombatEconomy(companion, combat);
      const commanded = Boolean(economy?.commanded);
      return {
        id: `command:${seatKey(companion)}`, kind: "command", name: F(K("Command"), { name: companion.name }, "Command {name}"),
        img: faceOf(companion), cost: { type: "action", actions: 1 }, companionUuid: companion.uuid, companion,
        tags: [companion.name], category: companion.name, summary: "", traits: ["auditory", "concentrate"],
        // first among Favorites while it's still to do this turn
        lead: !commanded && Boolean(economy?.active),
        disabled: commanded, disabledReason: commanded ? F(K("Already"), { name: companion.name }, "{name} is already commanded this turn.") : ""
      };
    });
}

/** One rail button: whose face, the actions they have left, and whether a command is still to give. */
function mate(actor, { combat, back = false } = {}) {
  const economy = getCombatEconomy(actor, combat);
  const token = tokenOf(actor);
  const seat = economy?.combatant;
  const minion = Boolean(seat?.isSeat && seat.kind === "minion");
  const due = minion && !economy.commanded && Boolean(economy.active) && !economy.actions;
  const state = !minion ? "" : economy.commanded ? L(K("Commanded"), "Commanded") : L(K("NotCommanded"), "Not commanded");
  return {
    uuid: String(actor.uuid ?? ""), tokenId: String(token?.id ?? ""), name: String(actor.name ?? ""), img: faceOf(actor),
    actions: economy ? Math.max(0, Number(economy.actions) || 0) : 0, due, back,
    tip: back ? F(K("Back"), { name: actor.name }, "Back to {name}") : state ? `${actor.name} · ${state}` : String(actor.name ?? "")
  };
}

/**
 * The rail's switches: on a master's HUD its companions on the scene; on a companion's HUD its master. Only creatures
 * this user can take control of, with a token here.
 */
export function creatureSwitches(actor, { combat = globalThis.game?.combat, tokens } = {}) {
  if (!actor || !combat) return [];
  const seat = combatantForActor(actor, combat);
  if (seat?.isSeat) {
    const master = seat.master?.actor;
    return master && canControl(master) && tokenOf(master) ? [mate(master, { combat, back: true })] : [];
  }
  if (!seat) return [];
  return companionsOf(actor, { combat, ...(tokens ? { tokens } : {}) })
    .filter(companion => canControl(companion) && tokenOf(companion))
    .map(companion => mate(companion, { combat }));
}

/**
 * What a companion's HUD shows where End Turn would be: Command (1 of the master's actions) for a minion not yet
 * commanded on its master's turn, else Back to the master.
 */
export function companionTurn(actor, { combat = globalThis.game?.combat } = {}) {
  const seat = combatantForActor(actor, combat);
  if (!seat?.isSeat) return null;
  const master = seat.master?.actor ?? null;
  const economy = getCombatEconomy(actor, combat);
  const mine = canControl(master);
  const command = seat.kind === "minion" && mine && Boolean(economy?.active) && !economy?.commanded;
  return {
    kind: seat.kind, master: String(master?.name ?? ""), masterTokenId: String(tokenOf(master)?.id ?? ""),
    whose: F(K("Turn"), { name: master?.name ?? "" }, "{name}'s turn"),
    command, back: mine && !command && Boolean(tokenOf(master)),
    backLabel: F(K("Back"), { name: master?.name ?? "" }, "Back to {name}")
  };
}

/** Take control of a creature's token, so the HUD follows it. */
export function switchTo(tokenId) {
  const token = globalThis.canvas?.tokens?.get?.(tokenId);
  if (!token?.control) return false;
  token.control({ releaseOthers: true });
  return true;
}

/** The chat line a command posts. */
export function commandLine(master, companion) {
  return F(K("Line"), { master: master?.name ?? "", name: companion?.name ?? "" }, "{master} commands {name}.");
}



const alive = actor => Number(actor?.hitPoints?.value ?? actor?.system?.attributes?.hp?.value ?? 1) > 0;

/**
 * The creatures a command action can order, on the scene and this user's to control. Animals and constructs: the
 * master's minions with that trait, each with the Command card that gives it its actions. Thralls aren't minions: every
 * living thrall here.
 */
export function orderChoices(master, trait, { combat = globalThis.game?.combat, tokens = globalThis.canvas?.tokens?.placeables ?? [] } = {}) {
  if (!master || !trait) return [];
  if (trait === "thrall") {
    const seen = new Set();
    return Array.from(tokens ?? []).flatMap(token => {
      const actor = token?.actor;
      if (!actor || seen.has(actor.uuid) || !traitsOf(actor).has("thrall") || !alive(actor) || !canControl(actor)) return [];
      seen.add(actor.uuid);
      return [{ uuid: String(actor.uuid ?? ""), tokenId: String(token.id ?? ""), name: String(actor.name ?? ""), img: faceOf(actor), commanded: false, card: null }];
    });
  }
  return commandActions(master, { combat, tokens })
    .filter(card => traitsOf(card.companion).has(trait))
    .map(card => ({ uuid: String(card.companionUuid ?? ""), tokenId: String(tokenOf(card.companion)?.id ?? ""), name: String(card.companion.name ?? ""), img: card.img, commanded: card.disabled, card }));
}

/** The creature an order goes to: the one picked, else the one targeted if it can still be commanded, else the first that can. */
export function orderChoice(choices, picked, targets = []) {
  if (!choices?.length) return null;
  const chosen = picked ? choices.find(choice => choice.uuid === picked) : null;
  if (chosen) return chosen;
  const aimed = Array.from(targets ?? []).map(token => choices.find(choice => (token?.id && choice.tokenId === token.id) || (token?.actor?.uuid && choice.uuid === token.actor.uuid))).find(Boolean);
  return (aimed && !aimed.commanded ? aimed : null) ?? choices.find(choice => !choice.commanded) ?? choices[0];
}

/**
 * Command an Animal or Command a Construct given to one of the master's own minions: that minion's Command card, under
 * the action's id and name. Commanding your own companion needs no check, so it replaces PF2e's roll.
 */
export function commandOrder(master, action, picks = {}, targets = []) {
  const trait = orderTrait(action);
  if (!trait || trait === "thrall") return null;
  const choice = orderChoice(orderChoices(master, trait), picks?.companion, targets);
  return choice?.card ? { ...choice.card, id: action.id, name: action.name, img: action.img || choice.card.img } : null;
}
