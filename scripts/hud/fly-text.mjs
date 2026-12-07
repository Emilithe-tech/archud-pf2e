/**
 * Fly text on the HUD's portraits when a check resolves: HIT, MISS, CRITICAL HIT!!!, CRITICAL MISS!!! for attacks,
 * SUCCESS / FAILURE (and their criticals) for other checks. It lands on the portrait of the creature the roll was
 * against when that's the hero or the target on screen, otherwise on the roller's. Respects PF2e's "show results"
 * metagame setting, blind rolls and Dice So Nice (waits for the dice to land).
 */
import { resultsVisible } from "./chat.mjs";

const L = key => globalThis.game?.i18n?.localize?.(key) ?? key;
const ATTACKS = new Set(["attack-roll", "spell-attack-roll"]);
const CHECKS = new Set(["attack-roll", "spell-attack-roll", "skill-check", "saving-throw", "perception-check", "flat-check", "check", "counteract-check"]);
const OUTCOMES = new Set(["criticalSuccess", "success", "failure", "criticalFailure"]);
const sameRef = (a, b) => Boolean(a && b && String(a) === String(b));

/** What to show for a chat message, and on whose portrait ("hero" or "target"), or null. */
export function rollFlyText(message, { hero = null, target = null, targetToken = null } = {}) {
  const context = message?.flags?.pf2e?.context;
  if (!context || !CHECKS.has(context.type) || !OUTCOMES.has(context.outcome)) return null;
  if (message.isContentVisible === false || message.blind) return null;
  if (!resultsVisible(message)) return null;
  const roller = message.actor?.uuid ?? (message.speaker?.actor ? `Actor.${message.speaker.actor}` : null);
  const against = context.target?.actor ?? null;
  const isHero = ref => sameRef(ref, hero?.uuid);
  const isTarget = ref => sameRef(ref, target?.uuid);
  const againstTarget = isTarget(against) || sameRef(context.target?.token, targetToken?.document?.uuid ?? targetToken?.uuid);
  let where = null;
  if (against && isHero(against)) where = "hero";
  else if (againstTarget) where = "target";
  else if (isHero(roller)) where = "hero";
  else if (isTarget(roller)) where = "target";
  if (!where) return null;
  const attack = ATTACKS.has(context.type);
  const key = attack ? { criticalSuccess: "CritHit", success: "Hit", failure: "Miss", criticalFailure: "CritMiss" }[context.outcome] : context.outcome;
  const critical = context.outcome === "criticalSuccess" || context.outcome === "criticalFailure";
  const text = L(`ARCHUD.ActionHud.PF2e.Fly.${key}`);
  return { where, text: critical ? `${text}!!!` : text, outcome: context.outcome, critical };
}

const reducedMotion = () => Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);

/** Wait for Dice So Nice to finish this message's dice, if it's going to show them. */
export function afterDice(message, timeout = 6000) {
  const dice = globalThis.game?.dice3d;
  if (!dice || !message?.rolls?.length || globalThis.game?.modules?.get?.("dice-so-nice")?.active === false) return Promise.resolve();
  return new Promise(resolve => {
    let id = null;
    const done = () => { if (id !== null) globalThis.Hooks?.off?.("diceSoNiceRollComplete", id); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, timeout);
    id = globalThis.Hooks?.on?.("diceSoNiceRollComplete", messageId => { if (messageId === message.id) done(); }) ?? null;
  });
}

/**
 * Float the text over a portrait. The layer lives on the HUD's root element, not inside a part, so the re-render that
 * the new chat message causes doesn't wipe it mid-flight.
 */
export function showFlyText(root, fly, { scale = 1 } = {}) {
  const art = root?.querySelector?.(fly.where === "hero" ? ".ah-hero .ah-art" : ".ah-tgt .ah-art:not(.ah-init-art)");
  if (!art) return null;
  const box = art.getBoundingClientRect(), frame = root.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.className = `ah-fly o-${fly.outcome} ${fly.critical ? "crit" : ""} ${reducedMotion() ? "still" : ""}`;
  layer.setAttribute("aria-live", "polite");
  Object.assign(layer.style, {
    left: `${(box.left - frame.left) / scale}px`, top: `${(box.top - frame.top) / scale}px`,
    width: `${box.width / scale}px`, height: `${box.height / scale}px`
  });
  const word = document.createElement("span");
  word.textContent = fly.text;
  layer.append(word);
  root.append(layer);
  if (fly.critical && !reducedMotion()) {
    art.animate?.([{ transform: "translate(0, 0)" }, { transform: "translate(-4px, 1px)" }, { transform: "translate(4px, -1px)" }, { transform: "translate(-3px, 0)" }, { transform: "translate(2px, 1px)" }, { transform: "translate(0, 0)" }], { duration: 420, easing: "ease-out" });
  }
  const remove = () => layer.remove();
  layer.addEventListener("animationend", event => { if (event.target === word) remove(); });
  setTimeout(remove, fly.critical ? 3200 : 2400);
  return layer;
}
