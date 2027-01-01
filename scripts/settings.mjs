import { syncSavePrompt } from "./hud/save-prompt.mjs";
import { DEFAULT_HEALTH_BANDS, DEFAULT_RECALL_ORDER, HEALTH_INDICATION_LABELS, HP_DISPLAY_LABELS, MODULE_ID, RECALL_FALSE_LABELS, REVEAL_MODES, REVEAL_MODE_LABELS } from "./hud/constants.mjs";

export function registerSettings() {
  const register = (key, data) => game.settings.register(MODULE_ID, key, data);
  const refreshHud = () => game.arcHud?.refresh?.();

  register("revealMode", {
    name: "Information reveal method",
    hint: "What players see about creatures they target. Always hidden: name, portrait, conditions and a health band only. Always shown: everything. Recall Knowledge: successful Recall Knowledge checks reveal facts. GM toggle: you reveal facts by hand from the HUD. Mechanic auto reveal: AC after an attack, a save once the creature rolls it, and weaknesses, resistances or immunities once damage triggers them. In the last three modes you can also reveal facts by hand. Allies and party members are always fully visible.",
    scope: "world", config: true, restricted: true, type: String,
    choices: { ...REVEAL_MODE_LABELS },
    default: REVEAL_MODES.RECALL,
    onChange: refreshHud
  });
  register("recallOrder", {
    name: "Recall Knowledge reveal order",
    hint: "The order facts are revealed by successful Recall Knowledge checks. Use: level, hp, ac, fortitude, reflex, will, weaknesses, resistances, immunities. Facts you leave out are revealed last.",
    scope: "world", config: true, restricted: true, type: String,
    default: DEFAULT_RECALL_ORDER,
    onChange: refreshHud
  });
  register("recallCriticalFacts", {
    name: "Critical success reveal amount",
    hint: "A success reveals one fact. A critical success reveals this many.",
    scope: "world", config: true, restricted: true, type: Number,
    range: { min: 1, max: 5, step: 1 },
    default: 2
  });
  register("announceReveals", {
    name: "Whisper Recall Knowledge reveals",
    hint: "Whisper the player (and GM) which facts a Recall Knowledge check just revealed. Note that this, like the HUD itself, tells the player their secret check succeeded.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true
  });
  register("announceMechanicReveals", {
    name: "Whisper mechanic reveals",
    hint: "Whisper the GM each time the mechanic mode reveals a fact.",
    scope: "world", config: true, restricted: true, type: Boolean, default: false
  });
  // The old health band switch, kept so Health indication can start where it was (on: Reveal with intel; off: Always hidden).
  register("showHealthBand", { scope: "world", config: false, restricted: true, type: Boolean, default: true, onChange: refreshHud });
  const bandWas = (() => { try { return game.settings.get(MODULE_ID, "showHealthBand") !== false; } catch { return true; } })();
  register("healthIndication", {
    name: "Health indication",
    hint: "What players see of a creature's health. Always hidden: nothing. Always approximate: a band (Unharmed, Injured, Near Death…), even once Hit Points is revealed. Reveal with intel: the band until Hit Points is revealed, then the exact HP. Always visible: the exact HP.",
    scope: "world", config: false, restricted: true, type: String,
    choices: Object.fromEntries(Object.entries(HEALTH_INDICATION_LABELS).map(([value, label]) => [value, label])),
    default: bandWas ? "intel" : "hidden",
    onChange: refreshHud
  });
  register("healthAfterKnowledge", { scope: "world", config: false, restricted: true, type: Boolean, default: false, onChange: refreshHud });
  // Health indication and its switch, kept so the two HP settings can start where they were: Always hidden is Off,
  // holding the band back until a knowledge check is Contextual, anything else On.
  const oldHealth = (() => { try { return game.settings.get(MODULE_ID, "healthIndication"); } catch { return "intel"; } })();
  const afterCheck = (() => { try { return game.settings.get(MODULE_ID, "healthAfterKnowledge") === true; } catch { return false; } })();
  const hpWas = oldHealth === "hidden" ? "off" : afterCheck ? "contextual" : "on";
  const hpChoices = Object.fromEntries(Object.entries(HP_DISPLAY_LABELS));
  register("hpEstimate", {
    name: "Display target HP estimates",
    hint: "The health band's name (Unharmed, Injured, Near Death…) on a creature whose Hit Points the party doesn't know. Contextual: once the party has learned something about it.",
    scope: "world", config: true, restricted: true, type: String, choices: hpChoices, default: hpWas, onChange: refreshHud
  });
  register("hpBar", {
    name: "Display target HP bar",
    hint: "The HP bar on a creature. Until the party knows its Hit Points the bar is split into the health bands. Contextual: once the party has learned something about it.",
    scope: "world", config: true, restricted: true, type: String, choices: hpChoices, default: hpWas, onChange: refreshHud
  });
  register("recallFalse", {
    name: "False information on a critical failure",
    hint: "Off: a critically failed Recall Knowledge check goes to the GM in chat and in Questions, to make up a value, write one or tell nothing. Auto: it reveals the next fact with a made-up value, whispered as a success would be. The GM sees which facts are false.",
    scope: "world", config: true, restricted: true, type: String, choices: Object.fromEntries(Object.entries(RECALL_FALSE_LABELS)), default: "off", onChange: refreshHud
  });
  // The GM's changes to what actions cost and include (custom-actions.mjs), set from a composer's pen or the settings
  // window's Actions page.
  register("actionChanges", { scope: "world", config: false, restricted: true, type: Object, default: {}, onChange: refreshHud });
  register("recallAsk", {
    name: "Players choose what they learn",
    hint: "After a Recall Knowledge check the player picks the fact they want to know, whatever the result. A critical failure on it goes to the GM to answer with false information, unless False information on a critical failure is Auto.",
    scope: "world", config: true, restricted: true, type: Boolean, default: false, onChange: refreshHud
  });
  register("movementCost", {
    name: "Movement cost",
    hint: "Max movement: a creature can move up to its Speed, in as many moves as it likes, before another action is taken. 1 action = 1 movement: each time the token moves is a Stride of its own.",
    scope: "world", config: true, restricted: true, type: String, choices: { speed: "Max movement", move: "1 action = 1 movement" }, default: "speed", onChange: refreshHud
  });
  register("trackMovement", {
    name: "Moving a token spends Strides",
    hint: "Moving your token spends one action per Speed of distance (a Stride). Stride and Step are hidden from the action list while this is on.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  register("trackBundles", {
    name: "Activities pay for their actions",
    hint: "Flurry of Blows, Sudden Charge, Double Slice and the like: after you use one, the Strikes, Strides and other actions its text gives you spend no further actions (Strikes still count toward the multiple attack penalty). What it gives only on a condition is checked by the HUD where it can.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  register("autoRollStrikeDamage", {
    name: "Auto roll for Strike on hit",
    hint: "A hit rolls its damage and a critical hit its critical damage straight away, and the result card shows it. Off: press Damage yourself.",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("autoPlaceAbilityArea", {
    name: "Place ability areas",
    hint: "When an ability's chat card names one area (Poison Breath's 30-foot cone), using it from the HUD starts placing it, then rolls the damage. Off: click the area on the card yourself.",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("autoRollAbilityDamage", {
    name: "Auto roll ability damage",
    hint: "When an ability's chat card has a single damage roll (Breath of the Dragon), using it from the HUD rolls that damage. Off: click the roll on the card yourself.",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("gmIntelOnClick", {
    name: "Auto open Intel when clicking an NPC actor",
    hint: "Select an enemy's token to see and reveal what the party knows about it, without targeting it. Not on that creature's own turn.",
    // Off unless a GM wants it.
    scope: "client", config: true, restricted: false, type: Boolean, default: false,
    onChange: refreshHud
  });
  register("recallSuggest", {
    name: "Suggest the Recall Knowledge skill",
    hint: "Recall Knowledge stars the skill that identifies the creature and picks it first, for everyone. Off, the best skill is picked and nothing hints at what the creature is.",
    scope: "world", config: true, restricted: true, type: Boolean, default: false,
    onChange: refreshHud
  });
  register("countOutsideRolls", {
    name: "Count rolls made outside the HUD",
    hint: "A Strike, a PF2e action or a spell used from the character sheet or a chat card spends your actions and advances MAP, as it would from the HUD.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  register("enforceEconomy", {
    name: "Enforce action limits",
    hint: "Block HUD actions when it isn't your turn or you don't have enough actions or reactions left. Turn off for tables that track actions loosely.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  // ArcHUD on or off for this player: the scene-control button, its menu's switch, the keybinding.
  register("enabled", { scope: "client", config: false, type: Boolean, default: true, onChange: value => game.arcHud?.applyPower?.(value) });
  register("autoShow", {
    name: "Open the HUD automatically in combat",
    hint: "When off, open it with the keybinding or game.arcHud.toggle().",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("autoApplyDamage", {
    name: "Apply damage automatically",
    hint: "A hit's damage goes on the creature it hit as soon as it's rolled, instead of waiting on that creature's portrait for its owner to take it. Shield Block and other reactions are left to the table.",
    scope: "world", config: true, restricted: true, type: Boolean, default: false
  });
  register("promptSaves", {
    name: "Ask players for saves",
    hint: "A player whose creature has to save against a spell gets a button to roll it, then sees the result.",
    scope: "world", config: true, restricted: true, type: Boolean, default: false, onChange: () => syncSavePrompt()
  });
  register("autoDying", {
    name: "Apply Dying at 0 HP",
    hint: "Player Core's rules, for characters. Down to 0 HP: unconscious and Dying 1 (2 from a critical hit or a critically failed save), plus Wounded. Damage while dying: Dying +1 (+2 on a critical). Healed to 1 HP or more: Dying and Unconscious end and Wounded goes up by 1. Nonlethal damage knocks out without Dying. Turn it off if another module already does this.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true
  });
  register("signatureRanks", {
    name: "Signature spells at every rank",
    hint: "A signature spell gets a card at each rank you can cast it at, as on the character sheet, not one card at its own rank.",
    scope: "client", config: true, type: Boolean, default: false,
    onChange: refreshHud
  });
  register("exploreBar", {
    name: "Out of combat: show the exploration bar",
    hint: "While no combat is running, a bar at the bottom left with your character's portrait, HP, Sheet, Party, Treat Wounds and Rest, menus of checks, skills and downtime rolls, and your exploration activity. The player list sits above it.",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => game.arcHud?.syncExplore?.()
  });

  // The player list above the HUD and the exploration bar (player-list.mjs).
  register("performanceStats", {
    name: "Display performance information",
    hint: "Each online user's ping and your framerate, in the player list above the HUD and the exploration bar.",
    scope: "client", config: true, type: String,
    choices: { both: "On", fps: "FPS only", ping: "Ping only", off: "Off" },
    default: "both",
    onChange: () => game.arcHud?.syncPlayerList?.()
  });
  register("playerList", {
    name: "Display other users",
    hint: "Who the player list above the HUD and the exploration bar shows: no one, the users online, or everyone. Its arrow shows everyone either way.",
    scope: "client", config: true, type: String,
    choices: { off: "Off", active: "Active only", all: "All" },
    default: "active",
    onChange: () => game.arcHud?.syncPlayerList?.()
  });
  register("playerListHidden", { scope: "client", config: false, type: Boolean, default: false, onChange: () => game.arcHud?.syncPlayerList?.() });

  register("intel", { scope: "world", config: false, type: Object, default: {}, onChange: refreshHud });
  register("healthBands", { scope: "world", config: false, type: Array, default: DEFAULT_HEALTH_BANDS.map(entry => ({ ...entry })) });

  // Themes: the theme in use and your own themes. Picked in ArcHUD's settings window (right-click the swords › Theme).
  const reTheme = () => { refreshHud(); game.arcHud?.explore?.render?.(); };
  register("theme", { scope: "client", config: false, type: String, default: "", onChange: reTheme });
  register("customThemes", { scope: "client", config: false, type: Array, default: [], onChange: reTheme });
  // the old style setting, read once to carry it over to `theme`
  register("hudStyle", { scope: "client", config: false, type: String, default: "sheet" });
  register("hudPrimary", { scope: "client", config: false, type: String, default: "#5e0000" });
  register("hudSecondary", { scope: "client", config: false, type: String, default: "#171f69" });
  register("playerAllLayout", {
    name: "All tab layout",
    hint: "How a character's All tab lists everything it can do. Rows: one row each with its roll, damage and range; the picked row opens on its text. Badges: rows for the character's own Strikes and actions, PF2e's basic and skill actions as badges, one line per skill. Cards: the cards of the other tabs in one scroll. Two column: a compact list, with what the picked one does beside it.",
    scope: "client", config: true, type: String,
    choices: { rows: "Rows", chips: "Badges", cards: "Cards", detail: "Two column" },
    default: "rows",
    onChange: refreshHud
  });
  // The Display page: the composer's minimum and maximum height, each "326" (px) or "40%" (of the window). The maximum
  // is the old Panel height (a number of px, which still reads); the minimum is new.
  register("panelHeight", {
    name: "Composer maximum height",
    hint: "The tallest the composer gets (the All tab and a creature's panel), in px or % of the window. Its top edge drags too.",
    scope: "client", config: false, type: String, default: "326",
    onChange: () => game.arcHud?.hud?.syncBounds?.()
  });
  register("panelMin", {
    name: "Composer minimum height",
    hint: "The shortest the composer gets, even with little in it, in px or % of the window.",
    scope: "client", config: false, type: String, default: "326",
    onChange: () => game.arcHud?.hud?.syncBounds?.()
  });
  // Outcomes on portraits, one switch for each portrait; both start where the old switch was.
  register("flyText", { scope: "client", config: false, type: Boolean, default: true });
  const flyWas = (() => { try { return game.settings.get(MODULE_ID, "flyText") !== false; } catch { return true; } })();
  register("flyTextHero", {
    name: "Display outcome on hero portrait",
    hint: "Float HIT, MISS, CRITICAL HIT!!! and the like over your portrait: your own checks and saves, and attacks against you.",
    scope: "client", config: true, type: Boolean, default: flyWas
  });
  register("flyTextTarget", {
    name: "Display outcome on target portrait",
    hint: "Float HIT, MISS, CRITICAL HIT!!! and the like over your target's portrait when you roll against it.",
    scope: "client", config: true, type: Boolean, default: flyWas
  });
  register("actionHudMinimized", { scope: "client", config: false, type: Boolean, default: false, onChange: refreshHud });
  register("actionHudChat", { scope: "client", config: false, type: Object, default: {} });
  // "auto" (fit the screen) or a size typed or picked on the Display page (50% to 200%; stored as a fraction, 1.1 = 110%)
  register("actionHudScale", {
    name: "HUD size",
    hint: "The HUD is laid out for 1920×1080 and grows to fit bigger screens. Set a fixed size instead on ArcHUD's Display page.",
    scope: "client", config: false, type: String,
    default: "auto",
    onChange: () => game.arcHud?.hud?.syncBounds?.()
  });
}
