# Player guide

What each part of the HUD does. For the GM's side, see the [GM guide](gm-guide.md).

## Turning it on

The crossed-swords button in the Token controls turns ArcHUD on or off, for you only. Right-click it for the settings. With ArcHUD off, Foundry's hotbar and player list come back.

The HUD opens when an encounter starts and closes when it ends. Between encounters you get the exploration bar.

## Your character (left)

- **Portrait:** your Hero Points and condition icons. Hover over a condition to read it. Click one to open the Conditions page, where you can raise, lower or remove it.
- **HP, shield and Focus Points,** with your AC beside them.
- **Saves, Perception, Class DC and Spell DC:** the die rolls each one.
- **At 0 HP** those tiles become Dying and Wounded, with the recovery check and Heroic Recovery.

The tab above shows whose turn it is, your initiative, and the multiple attack penalty (MAP) your next attack takes.

## Your target (right)

The creature you're targeting, with what the party has learned about it. With several targets you get a list, with what your last Strike did to each. **Chat** switches this side to the chat log.

**Recall** rolls Recall Knowledge about your target. **Intel** shows what the party has learned about it so far.

## Cards (middle)

The tabs along the bottom sort your actions: All, Favorites, Saved, Strikes, Basic, Skills, Proficiencies, Feats, Spells, Items, Companions and Macros. If they don't all fit, the rest go under **More**.

- Click a card to open it, or press 1 to 9 and 0 for the first ten.
- Right-click a card to add it to Favorites or take it out. Favorites also lists what you used last.
- Greyed-out cards can't be used right now. You can still open one and add it to your plan.

## The composer

Picking a card opens it here with its choices. **Back** or Esc returns to the cards.

**Strikes.** Pick the attack (first, second, third), a versatile weapon's damage type, and the ammunition. Draw, Sheathe, Reload and changing your grip are here too. A hit rolls its damage by itself, and a critical hit rolls critical damage. A Hero Point rerolls the last check.

**Spells.** Pick the rank, and the version if the spell has more than one, like Heal. **Place area** puts the area on the map, and every creature inside is added. After you cast, **Roll saves** rolls a save for each creature, except player characters. Click a creature's result to change it if the table rules otherwise, then apply its damage. Four targets or more show as a list.

**Saves against spells.** With **Ask players for saves** on, a spell cast from the HUD at a player's creature puts a button in the middle of that player's screen: one click rolls the save and shows the result. It works with the HUD closed too.

![Heal's four versions, each with its cost and range](images/heal.webp)

**Skills.** Pick the skill to roll with, if the action allows more than one.

**Activities.** Sudden Charge, Flurry of Blows, Double Slice and others show the actions they include as cards. **Add action** takes you to your Strikes to pick one that fits. What an activity includes costs nothing more. **Complete** ends it early.

Every composer also has the full rules text, the item's sheet, and send to chat. Where PF2e allows it, you can roll with fortune, misfortune, a bonus or in secret.

## The bar

From the left: actions left, reaction, MAP, and how far you can still move. Then the tabs, your companions, and these tools:

- **Readied:** an action you paid for with Ready. It costs 2 actions, then fires later with your reaction.
- **Plan:** actions you lined up with **Add to plan**. **Run plan** uses them in order, against the targets you planned them for.
- **Action History:** what you did this turn, with its cost, attack penalty and result.

## Undo

Undo gives back the actions, reaction and MAP of an action. It also takes back the damage it did, returns the spell slot, Focus Point or use it spent, and moves your token back. Undo on any row goes back to before that action.

Deleting an action's chat card gives its actions back as well, but leaves the damage.

## Movement

On your turn, moving your token spends a Stride for each Speed of distance. How moves add up is a GM setting.

## Rolling from your sheet

Strikes, actions and spells you use from the character sheet or a chat card still spend your actions and raise your MAP.

## When you get hit

A flag on your portrait shows the damage waiting. Click it for who hit you, the result, and **Damage**, **Half** and **Double**, plus **Block** when your shield is raised. Several hits wait in order. If the GM applies damage automatically, you won't see the flag.

## The party

**Party**, above the cards, opens a card for each party member with their HP, Hero Points and conditions. You can target them, open their sheet, or pin them to the HUD.

## Companions

Animal companions, familiars, summoned creatures and eidolons act on their master's turn, so their faces sit on your bar. Click one to open its HUD.

- A minion has no actions until you **Command** it. That costs you 1 action and gives it 2.
- An eidolon shares its summoner's actions, reaction and MAP.

## Macros

Tick rows in Action History and press **Save as a Macro**. It goes in your macros and on the first free hotbar slot.

- With ArcHUD on, the macro uses the HUD: it spends actions, counts MAP and can be undone.
- With ArcHUD off, or in a world without it, the same macro rolls straight through PF2e.

On the **Macros** tab, clicking a macro shows its steps. **Run** plays it, and the pen edits it: add, remove or reorder steps, or change a step's choices.

## Out of combat

The exploration bar shows your portrait, HP and Hero Points, with buttons for your sheet, the party sheet, Treat Wounds and resting for the night. Its menus roll checks, saves and skills, start downtime, and set your exploration activity. **Initiative** in Checks rolls and joins the encounter. The eye makes your rolls secret.

## Limits

- PF2e's skill actions can't be rolled with fortune or misfortune from the HUD.
- An ability with a choice of two areas (a cone or a line) is left for you to place.
- Stunned and slowed are read at the start of your turn.
- Share Life ends past 30 feet when damage comes in, not at the moment someone moves away.
- A macro played without ArcHUD skips reloading, damage type and ammunition choices, activities and areas.
