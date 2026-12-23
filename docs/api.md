# Macros and modules

ArcHUD's functions are on `game.arcHud`.

```js
// Turn ArcHUD on or off, for this user
game.arcHud.toggle();

// Open the settings window
game.arcHud.openConfig();

// Use an action, as its card would
await game.arcHud.executeAction(actor, "pf2e:demoralize", { targetToken });

// Play steps, as a macro saved from Action History does
await game.arcHud.runSteps({
  actor: actor.uuid,
  steps: [{ id: "pf2e:seek", name: "Seek", kind: "system-action", selections: {} }]
}, { actor, token });

// GM: put a save button on a player's HUD
game.arcHud.requestSave({ actorUuid: actor.uuid, key: "reflex", dc: 22, label: "Fireball" });

// GM: make the party forget what it learned about a creature
await game.arcHud.resetIntel(creature);
```

## Action ids

| Kind | Id |
|---|---|
| Strike | `strike:<itemId>:<slug>` |
| Action or feat | `item:<itemId>` |
| PF2e action | `pf2e:<action-slug>` |
| Spell | `spell:<entryId>:<spellId>` |
| Consumable | `consumable:<itemId>` |
| Macro | `macro:<macroId>` |

## Adding cards from your module

Register a function that returns cards for an actor. ArcHUD calls it whenever it lists that actor's actions.

```js
game.arcHud.registerHudActionProvider("my-module", actor => [{
  id: "my-module:signal",
  name: "Signal",
  img: "icons/svg/light.svg",
  cost: { type: "action", actions: 1 },
  domain: "actions",
  execute: async ({ actor }) => {
    ui.notifications.info(`${actor.name} signals.`);
    return true;
  }
}]);
```

It returns a function that removes the provider.

## Working on ArcHUD

```sh
npm install   # Handlebars, used by the template tests
npm test
```

The tests run against mocked Foundry and PF2e objects, so they don't need Foundry.
