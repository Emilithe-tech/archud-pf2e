import { MODULE_ID } from "./hud/constants.mjs";
import { PARTIALS, PART_TEMPLATES, registerActionHud, registerHudKeybindings } from "./hud/controller.mjs";
import { registerHudActionProvider } from "./hud/discovery.mjs";
import { TEMPLATE as EXPLORE_TEMPLATE, registerExploreBar } from "./hud/explore.mjs";
import { registerIntelHooks } from "./hud/intel-hooks.mjs";
import { registerDyingAutomation } from "./hud/dying.mjs";
import { applyPower, registerPower } from "./hud/power.mjs";
import { WINDOW_PARTIALS, WINDOW_TEMPLATE, closeConfig, openConfig, refreshConfig, registerConfigMenu } from "./hud/config.mjs";
import { ORDER_TEMPLATE } from "./hud/order-window.mjs";
import { migrateTheme } from "./hud/themes.mjs";
import { runSteps } from "./hud/macro.mjs";
import { registerSheetSync } from "./hud/sheet-sync.mjs";
import { registerWindows } from "./hud/windows.mjs";
import { registerSettings } from "./settings.mjs";

/**
 * Foundry reads module.json only when a world launches, so a stylesheet added or renamed in the manifest isn't loaded
 * after a plain reload. Add it ourselves when it's missing, so an update only ever needs F5.
 */
function ensureStylesheet() {
  const path = `modules/${MODULE_ID}/styles/action-hud.css`;
  const loaded = [...document.querySelectorAll("link[rel='stylesheet']")].some(link => link.getAttribute("href")?.includes(path));
  if (loaded) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = foundry.utils.getRoute(path);
  document.head.append(link);
}

Hooks.once("init", async () => {
  if (game.system?.id !== "pf2e") {
    console.warn(`${MODULE_ID} | This module needs the PF2e system; it stays inactive in ${game.system?.id}.`);
    return;
  }
  ensureStylesheet();
  registerSettings();
  registerHudKeybindings();
  // The Veilrunner templates repeat action chevrons with {{#times}}, which Foundry doesn't ship.
  if (!Handlebars.helpers.times) {
    Handlebars.registerHelper("times", function (count, options) {
      let out = "";
      for (let index = 0; index < (Number(count) || 0); index++) out += options.fn(index);
      return out;
    });
  }
  game.arcHud = { registerHudActionProvider };
  registerActionHud();
  // out of combat: the exploration bar (board Rounds 45–52)
  registerExploreBar();
  registerIntelHooks();
  registerSheetSync();
  // dying at 0 HP, by PF2e's rules (Dec 4, 21:13)
  registerDyingAutomation();
  // the one button: on/off, right-click for settings (Round 54)
  registerPower();
  Object.assign(game.arcHud, { applyPower, openSettings: openConfig, closeSettings: closeConfig, openConfig, refreshConfig, runSteps });
  // the settings window (board Rounds 55–59): a button in Foundry's Configure Settings too
  registerConfigMenu();
  await foundry.applications.handlebars.loadTemplates([...PART_TEMPLATES, ...PARTIALS, EXPLORE_TEMPLATE, WINDOW_TEMPLATE, ...WINDOW_PARTIALS, ORDER_TEMPLATE]);
});

// the old "HUD style" setting becomes the theme in use, once (custom colours become a theme of your own named Custom)
Hooks.once("ready", () => { if (game.system?.id === "pf2e") migrateTheme().catch(error => console.warn(`${MODULE_ID} | theme`, error)); });
// the same user in more than one window: one of them runs the one-client automations (Dec 10 testing)
Hooks.once("ready", () => { if (game.system?.id === "pf2e") registerWindows(); });
