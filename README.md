# ArcHUD (PF2e)

[![Latest release](https://img.shields.io/github/v/release/Emilithe-tech/archud-pf2e?label=Release&color=5e0000)](https://github.com/Emilithe-tech/archud-pf2e/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Emilithe-tech/archud-pf2e/total?label=Downloads&color=171f69)](https://github.com/Emilithe-tech/archud-pf2e/releases)
![Foundry VTT 14](https://img.shields.io/badge/Foundry_VTT-14-c9a44c)
![PF2e 8](https://img.shields.io/badge/PF2e-8.0%2B-c9a44c)
[![Discord](https://img.shields.io/badge/Discord-ArcVeil_Studios-5865f2)](https://discord.gg/Pvfzdtp8Yq)

ArcHUD started as inspiration from retro MMO interfaces: being able to know what you have as well as your target. It uses the Action HUD designed by ArcVeil Studios and brings it to the Pathfinder Second Edition system on Foundry VTT. Players and GMs can effortlessly use the HUD to plan, undo, and save their combat actions in a fashionable user interface.

![Ezren picks Breathe Fire, aims the cone at two kobolds, casts it, and both saves and their damage show in the HUD](docs/images/breathe-fire.gif)

[Watch the showcase video on YouTube](https://youtu.be/q14Xd4aveiY)

## Install

1. On Foundry's setup screen, open **Add-on Modules** and click **Install Module**.
2. Search for **ArcHUD (PF2e)** and click **Install**.
3. Open your world, go to **Game Settings**, then **Manage Modules**, and turn on **ArcHUD (PF2e)**.
4. If you use another action HUD, turn it off so the two don't cover each other.

You can also paste this into the **Manifest URL** box:

```
https://github.com/Emilithe-tech/archud-pf2e/releases/latest/download/module.json
```

ArcHUD needs Foundry VTT 14 and the PF2e system 8.0 or later. It was last tested on Foundry 14.371 with PF2e 8.7.2. It doesn't need any other module.

## Your first fight

1. Select your token. The HUD opens when the encounter starts.
2. Target an enemy.
3. Pick a card, then press **Strike**, **Cast** or **Use**. The number keys use the first ten cards.
4. Changed your mind? Open **Action History** (the clock) and press **Undo**.
5. Press **End turn**.

A crossed-swords button in the Token controls turns ArcHUD on and off, just for you. Right-click it for the settings, or open them from Foundry's **Configure Settings**.

## What it does

### Strikes and spells

Every Strike, spell, skill action, feat and item your character has is a card. A card opens with its choices: the attack's penalty, the damage type, the ammunition, the spell's rank, or which version of Heal to cast. A Strike that hits rolls its damage right away.

![Kyra's Scimitar, open on a critical hit for 8 damage, with buttons to apply the damage, half or double](docs/images/strike.webp)

Area spells are placed on the map, and each creature inside shows its save and its damage. With four targets or more, they become a list.

![Daze on nine creatures, each with its result, its damage and a button to apply it](docs/images/many-targets.webp)

### Your actions, counted

The bar at the bottom shows the actions and the reaction you have left, your multiple attack penalty, and how far you can still move. It takes off actions for slowed and stunned and adds one for quickened. Moving your token spends Strides. Activities such as Sudden Charge and Flurry of Blows include their own Strikes and movement, so those cost nothing more.

### Plan, undo and save

Add actions to a plan while you wait, then run the whole plan on your turn.

![A plan of two Strikes, with the Run plan button](docs/images/plan.webp)

Action History lists everything you did this turn. Undo gives back the actions, the attack penalty, the damage and the spell slot. Tick some rows to save them as a macro, which goes on your hotbar like any other.

![Action History with two Strikes ticked and named as a macro](docs/images/history.webp)

### Incoming damage

When something hits you, the hit waits on your portrait. Open it to take the damage, half or double, or to block it with your shield.

![A hit on Kyra with Damage, Half, Double and Block](docs/images/incoming-damage.webp)

### Recall Knowledge

Players see what the party has learned about a creature, and a rough idea of its health. A successful Recall Knowledge check fills in the next fact on the target. The GM picks the order, how much a critical success gives, and what happens on a critical failure. There are four other ways to reveal a creature, including showing everything.

![A critical success on Recall Knowledge fills in the target's Hit Points and AC](docs/images/recall-knowledge.webp)

### Dying

At 0 HP, ArcHUD applies Dying and Wounded by PF2e's rules, and the recovery check and Heroic Recovery take the place of your saves.

![Ezren at Dying 1, with the recovery check](docs/images/dying.webp)

### Companions

Animal companions, familiars, summoned creatures and eidolons get their own HUD on their master's turn. Commanding a minion spends your action and gives it its two.

### Out of combat

A smaller bar has your exploration activity, checks, skills, downtime, Treat Wounds and rest.

<img src="docs/images/exploration.webp" width="460" alt="The exploration bar's menu of activities and checks">

### For the GM

ArcHUD allows you to see everything you need in battle without having to juggle multiple actor sheets, as well as having integrated automation for conditions and Recall Knowledge.

A creature's whole stat block is a searchable list you can Strike and use abilities from. ArcHUD suggests the Strike with the most expected damage and counts recharges down for you.

![The Juvenile Horned Dragon's actions, with Jaws suggested](docs/images/gm-creature.webp)

Hits on your creatures wait in one Damage Queue, and Intel shows what the party has learned about each creature, including any false information you gave them.

### Themes

There are 27 class themes, a dark one and PF2e's own colors. You can also build your own, down to each tab and button, and share it as a code.

![The HUD in four class themes](docs/images/themes.webp)

## Guides

| Page | What's in it |
|---|---|
| [Player guide](docs/guide.md) | Every part of the HUD, the composer, plans, macros and companions |
| [GM guide](docs/gm-guide.md) | Creatures, what players see, false information, and damage |
| [Settings and hotkeys](docs/settings.md) | Every setting, where it is, and what it starts as |
| [Macros and modules](docs/api.md) | Calling ArcHUD from a macro or your own module |
| [Changelog](CHANGELOG.md) | What changed in each version |

## Common questions

**The HUD doesn't open.** Check that the crossed-swords button in the Token controls is lit, that an encounter is running, and that you own the token you selected.

**My players can't see a creature's AC or saves.** That's the default: they learn them with Recall Knowledge. The GM can change it in the ArcHUD settings, under **Game settings**, with **Information reveal method**.

**It won't let me act when it isn't my turn.** The GM can turn off **Enforce action limits** in **Game settings**. ArcHUD still counts actions but stops blocking them.

**Does it change my rolls?** No. Every roll goes through PF2e's own checks, damage and chat cards.

**Where did Foundry's hotbar go?** ArcHUD covers it in combat. Your hotbar macros are on the **Macros** tab, and turning ArcHUD off brings the hotbar back.

## Help and bug reports

Report a bug on [GitHub Issues](https://github.com/Emilithe-tech/archud-pf2e/issues), or ask in the [ArcVeil Studios Discord](https://discord.gg/Pvfzdtp8Yq). It helps to know:

- your ArcHUD, PF2e and Foundry versions
- what you clicked, and what happened
- whether it still happens with your other modules off
- any red text in the browser console (F12)

## License

Copyright © 2026 Emilithe (ArcVeil Studios). ArcHUD is free software under the [GNU General Public License](LICENSE), version 3 or any later version.

The pictures show Paizo's characters and the Pathfinder Beginner Box in Foundry VTT. That art isn't part of ArcHUD, and ArcHUD isn't made or endorsed by Paizo.
