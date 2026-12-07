import { DEFAULT_HEALTH_BANDS, DEFAULT_RECALL_ORDER, MODULE_ID, REVEAL_MODES, REVEAL_MODE_LABELS } from "./hud/constants.mjs";

export function registerSettings() {
  const register = (key, data) => game.settings.register(MODULE_ID, key, data);
  const refreshHud = () => game.arcHud?.refresh?.();

  register("revealMode", {
    name: "Target intel: reveal mode",
    hint: "What players see about creatures they target. Always hidden: name, portrait, conditions and a health band only. Always shown: everything. Recall Knowledge: successful Recall Knowledge checks reveal facts. GM toggle: you reveal facts by hand from the HUD. Mechanic auto reveal: AC after an attack, a save once the creature rolls it, and weaknesses, resistances or immunities once damage triggers them. In the last three modes you can also reveal facts by hand. Allies and party members are always fully visible.",
    scope: "world", config: true, restricted: true, type: String,
    choices: { ...REVEAL_MODE_LABELS },
    default: REVEAL_MODES.RECALL,
    onChange: refreshHud
  });
  register("recallOrder", {
    name: "Target intel: Recall Knowledge order",
    hint: "The order facts are revealed by successful Recall Knowledge checks. Use: level, hp, ac, fortitude, reflex, will, weaknesses, resistances, immunities. Facts you leave out are revealed last.",
    scope: "world", config: true, restricted: true, type: String,
    default: DEFAULT_RECALL_ORDER,
    onChange: refreshHud
  });
  register("recallCriticalFacts", {
    name: "Target intel: facts per critical success",
    hint: "A success reveals one fact. A critical success reveals this many.",
    scope: "world", config: true, restricted: true, type: Number,
    range: { min: 1, max: 5, step: 1 },
    default: 2
  });
  register("announceReveals", {
    name: "Target intel: whisper Recall Knowledge reveals",
    hint: "Whisper the player (and GM) which facts a Recall Knowledge check just revealed. Note that this, like the HUD itself, tells the player their secret check succeeded.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true
  });
  register("announceMechanicReveals", {
    name: "Target intel: whisper mechanic reveals",
    hint: "Whisper the GM each time the mechanic mode reveals a fact.",
    scope: "world", config: true, restricted: true, type: Boolean, default: false
  });
  register("showHealthBand", {
    name: "Target intel: show health band",
    hint: "Show an unknown creature's condition as a band (Unharmed, Injured, Near Death…) instead of nothing.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  register("trackMovement", {
    name: "Economy: charge actions for token movement",
    hint: "Moving your token spends one action per Speed of distance (a Stride). Stride and Step are hidden from the action list while this is on.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  register("trackBundles", {
    name: "Economy: actions inside an activity are already paid for",
    hint: "Flurry of Blows, Sudden Charge, Double Slice and the like: after you use one, the Strikes, Strides and other actions its text gives you spend no further actions (Strikes still count toward the multiple attack penalty). What it gives only on a condition is checked by the HUD where it can.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  register("autoRollStrikeDamage", {
    name: "Strikes: roll damage on a hit",
    hint: "A hit rolls its damage and a critical hit its critical damage straight away, and the result card shows it. Off: press Damage yourself.",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("autoPlaceAbilityArea", {
    name: "Abilities: place the area on use",
    hint: "When an ability's chat card names one area (Poison Breath's 30-foot cone), using it from the HUD starts placing it, then rolls the damage. Off: click the area on the card yourself.",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("autoRollAbilityDamage", {
    name: "Abilities: roll the damage on use",
    hint: "When an ability's chat card has a single damage roll (Breath of the Dragon), using it from the HUD rolls that damage. Off: click the roll on the card yourself.",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("gmIntelOnClick", {
    name: "GM: clicking a creature opens its Intel",
    hint: "Select an enemy's token to see and reveal what the party knows about it, without targeting it. Not on that creature's own turn.",
    // Dec 1 (Emily: "when clicking a actor it should not open directly to the recall intel menu"): off unless a GM wants it.
    scope: "client", config: true, restricted: false, type: Boolean, default: false,
    onChange: refreshHud
  });
  register("countOutsideRolls", {
    name: "Economy: count rolls made outside the HUD",
    hint: "A Strike, a PF2e action or a spell used from the character sheet or a chat card spends your actions and advances MAP, as it would from the HUD.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  register("enforceEconomy", {
    name: "Economy: enforce action limits",
    hint: "Block HUD actions when it isn't your turn or you don't have enough actions or reactions left. Turn off for tables that track actions loosely.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true,
    onChange: refreshHud
  });
  // ArcHUD on or off for this player (Round 54): the scene-control button, its menu's switch, the keybinding
  register("enabled", { scope: "client", config: false, type: Boolean, default: true, onChange: value => game.arcHud?.applyPower?.(value) });
  register("autoShow", {
    name: "Open the HUD automatically in combat",
    hint: "When off, open it with the keybinding or game.arcHud.toggle().",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("autoDying", {
    name: "Dying: apply it at 0 HP",
    hint: "Player Core's rules, for characters. Down to 0 HP: unconscious and Dying 1 (2 from a critical hit or a critically failed save), plus Wounded. Damage while dying: Dying +1 (+2 on a critical). Healed to 1 HP or more: Dying and Unconscious end and Wounded goes up by 1. Nonlethal damage knocks out without Dying. Turn it off if another module already does this.",
    scope: "world", config: true, restricted: true, type: Boolean, default: true
  });
  register("exploreBar", {
    name: "Out of combat: show the exploration bar",
    hint: "While no combat is running, a bar at the bottom left with your character's portrait, HP, Sheet, Party, Treat Wounds and Rest, menus of checks, skills and downtime rolls, and your exploration activity. Foundry's player list hides while it shows.",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => game.arcHud?.syncExplore?.()
  });

  register("intel", { scope: "world", config: false, type: Object, default: {}, onChange: refreshHud });
  register("healthBands", { scope: "world", config: false, type: Array, default: DEFAULT_HEALTH_BANDS.map(entry => ({ ...entry })) });

  // Themes (board Rounds 57–59, built Dec 6): the theme in use, your own themes, starred ones, the last used, which rows of the
  // Theme page are open and how it's sorted. Picked in ArcHUD's settings window (right-click the swords › Theme).
  const reTheme = () => { refreshHud(); game.arcHud?.explore?.render?.(); };
  register("theme", { scope: "client", config: false, type: String, default: "", onChange: reTheme });
  register("customThemes", { scope: "client", config: false, type: Array, default: [], onChange: reTheme });
  register("starredThemes", { scope: "client", config: false, type: Array, default: [] });
  register("recentThemes", { scope: "client", config: false, type: Array, default: [] });
  register("themeRows", { scope: "client", config: false, type: Object, default: {} });
  register("themeSort", { scope: "client", config: false, type: String, default: "colour" });
  // the old style setting, read once to carry it over to `theme`
  register("hudStyle", { scope: "client", config: false, type: String, default: "sheet" });
  register("hudPrimary", { scope: "client", config: false, type: String, default: "#5e0000" });
  register("hudSecondary", { scope: "client", config: false, type: String, default: "#171f69" });
  register("playerAllLayout", {
    name: "All tab: layout for your characters",
    hint: "How a character's All tab lists everything it can do. Rows: one row each with its roll, damage and range; the picked row opens on its text. Rows and chips: rows for the character's own Strikes and actions, PF2e's basic and skill actions as chips, one line per skill. Cards: the cards of the other tabs in one scroll. List and detail: a compact list, with what the picked one does beside it.",
    scope: "client", config: true, type: String,
    choices: { rows: "Rows", chips: "Rows and chips", cards: "Cards", detail: "List and detail" },
    default: "rows",
    onChange: refreshHud
  });
  register("panelHeight", {
    name: "All tab: tallest the panel gets",
    hint: "The most room the All panel takes above the bar, for creatures and characters alike, at 100% HUD size. 326 is the height an opened action has. Longer lists scroll inside it. It is also never taller than the window allows.",
    scope: "client", config: true, type: Number,
    range: { min: 326, max: 606, step: 10 },
    default: 326,
    onChange: () => game.arcHud?.hud?.syncBounds?.()
  });
  register("flyText", {
    name: "Show roll outcomes on portraits",
    hint: "Float HIT, MISS, CRITICAL HIT!!! and the like over the hero's or target's portrait when a check resolves.",
    scope: "client", config: true, type: Boolean, default: true
  });
  register("actionHudMinimized", { scope: "client", config: false, type: Boolean, default: false, onChange: refreshHud });
  register("actionHudChat", { scope: "client", config: false, type: Object, default: {} });
  register("actionHudScale", {
    name: "HUD size",
    hint: "The HUD is laid out for 1920×1080 and grows to fit bigger screens. Pick a fixed size instead if you prefer.",
    scope: "client", config: true, type: String,
    choices: { auto: "Fit the screen", 1: "100%", "1.25": "125%", "1.5": "150%", 2: "200%" },
    default: "auto",
    onChange: () => game.arcHud?.hud?.syncBounds?.()
  });
}
