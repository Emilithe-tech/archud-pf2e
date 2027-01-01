# Changelog

Versions are X.Y.Z: Y goes up for new features, Z for bug fixes. Changes not released yet go under the next version's heading.

## 1.4.0

### Added
- Roll saves, a button in a spell's composer once it's cast at two creatures or more: every creature without a result rolls its own save, one after another, with its own modifiers. When a player clicks it, the GM's window rolls for the creatures the player doesn't own. Player characters are left out, so their players roll their own; a click on their result still rolls it. A result already there is kept, and a click still changes it.
- Ask players for saves, a GM setting on Automation (off by default): when a spell cast from the HUD calls for a save from a player's creature, that player gets a button to roll it in the middle of their screen, with the HUD open or closed. One click rolls it against the spell's DC, shows the result, and fills in the caster's target card. Saves that follow a spell attack (Disintegrate) aren't asked for.

### Fixed
- Damage applied to or dismissed from an unlinked token (most monsters) could stay in the Damage Queue, and on that creature's portrait, until Foundry was reloaded. It goes away at once, as does damage taken back with Undo. An ability's recharge on such a token clears the same way.
- Undoing an action that hit the same creature more than once could give back only some of its Hit Points. It gives them all back.
- Several of the same creature in a spell's area all took the result of whichever one rolled its save last, so a penalty on one of them made no difference to it. Each creature keeps its own save, rolled with its own modifiers.

## 1.3.2

### Fixed
- Spells with four targets or more: the target cards covered the composer's Done, Add to plan and Cast buttons, and from seven targets the last ones were behind the bottom bar. Each target is a row now, with its picture, name, result (click it to change it), damage and Apply. Before the cast the rows are beside the spell's details; once it's cast they take that space too, in two columns. A longer list scrolls. Two or three targets keep their cards.
- A spell's target cards showed each creature's real name, even to a player whose GM hides that name (the Targets list said Unknown Creature). They use the name the player may see.
- Clicking one of a spell's targets to see it in the target column moved it to the front of the list. It stays where it was.

## 1.3.1

### Added
- The GM's Intel panel reveals weaknesses, resistances and immunities one at a time: when a creature has more than one, each is a tag in the list to reveal or hide on its own, and the switch still does the whole list. Hiding one of a list the party knew whole keeps the others known.
- A necromancer with the Reaper fatal method: after Create Thrall, the HUD holds Thrall Teamwork's free melee Strike, once a round.
- Signature spells at every rank, a player setting on Display (off by default): a signature spell gets a card at each rank it can be cast at, as on the character sheet, each casting at its own rank, so nobody has to remember its base rank.
- Share Life (the spell): casting it, from the HUD, a plan or the character sheet, links the creature targeted to the caster. With PF2e Utility Buttons active and its life link automation on, the creature gets that module's Share Life effect and that module moves the Hit Points. Otherwise ArcHUD does it all: the creature takes half of the damage PF2e applies to it (rounded down) and the caster takes the rest, without resistances or weaknesses, and PF2e's damage card says so. The link ends when the creature is more than 30 feet from the caster, or once either of them is at 0 Hit Points.

### Fixed
- Spells with a choice of actions or slots (Heal, Harm, Protector Tree, Spirit Link and others) stayed lit when it wasn't the character's turn. They're greyed out like the rest, and still open to plan.
- Unlinked tokens of the same creature (reinforcements of a creature already in the fight) all took the turn of the first one in the encounter, so a creature that joined late could only act on that one's turn. Each token now has its own place in the initiative order.
- Undo from the turn's history gave back the actions but not the spell slot, Focus Point or use a cast spent. It gives them back too.
- Run Plan cast spells and used actions against whatever was targeted at that moment, not the creatures they were planned against, so a spell's effect (Share Life's) could miss its target. Each planned entry targets its own creatures again before it runs.
- Flurry of Blows (and other activities) planned with their Strikes picked in the composer put only the activity in the plan. Its picked parts now follow it, at no cost, up to a part that moves first.
- The shield's Raise a Shield in the Strikes tab couldn't be planned. It opens its own view, like Reload, with Raise a Shield and Add to plan; Draw, Grip, Sheathe and the like still happen at once.

## 1.3.0

### Added
- False information on Recall Knowledge: Game settings › Target intel › False information on a critical failure (Off by default). On Off, a critically failed Recall Knowledge check goes to the GM for the fact a success would have revealed: a whisper with Make one up, Write it and Tell nothing, and a row in Questions on the rail. On Auto, it reveals that fact with a made-up value. The player's whisper reads as a success's would; the GM gets a second whisper naming the false value.
- The GM can give the party a false value for any fact from the Intel panel: each fact's mask button opens an editor for the value (or the weaknesses, resistances and immunities), with Make it true, Forget and Reveal. Hit Points can be false too: the party sees the damage really taken out of the made-up total. A false value, there and in Questions, can be typed (a click selects it) or stepped with − and +.
- Players choose what they learn (Game settings › Target intel, off by default): after a Recall Knowledge check the HUD asks the player which fact they want to know, whatever the result, and a success reveals that fact. A critical failure on it reveals a made-up value with False information on Auto; otherwise it goes to the GM as a question, answered from its chat message (Make one up, Write it, Tell nothing) or from the Questions list on the rail (the real value, a false value to send). Without the HUD the question comes as a dialog.
- An activity that holds other actions (Sudden Charge, Flurry of Blows, Double Slice and the rest) shows them in its composer as cards the size of a Strike's: a movement card with its distance, and an Add action card for the action it takes. Add action opens the HUD's tab for that kind of action (Strikes for a Strike) with only what fits enabled (a melee Strike for Sudden Charge) and a button back to the activity; the picked card takes its place. After Use the composer stays open: each card shows whether its part is used or still there, the next part is the main button at no cost, and Complete ends the activity, giving up anything it didn't use. A part used from the activity opens its own composer and comes back to the activity. Leaving without Complete puts the activity's cards first among the HUD's cards until it ends.
- The GM can change what an action costs and includes: the pen in an action's or activity's composer opens Costs (free, 1 to 3 actions, a reaction), Attacks (how many it counts as for the multiple attack penalty), For (that character or everyone) and Includes (the actions it holds, each with how many and when: always, if an enemy is in reach, if the Strike hits), with Reset to PF2e, Cancel and Save. A change for one character comes before one for everyone, and both come before what the HUD reads from the rules text; the HUD's cards, the activity's cards and rolls from the sheet use it. The settings window's Actions page (GM) lists every change with who it's for, its cost and what it includes; its pen opens the change under its row, × puts the action back as PF2e has it (after asking), and Add an action makes one for an action by name, its cost and parts left as PF2e has them until they're set.
- Movement cost (Automation › Actions): Max movement, the default, lets a creature move up to its Speed in as many moves as it likes before another action is taken; 1 action = 1 movement makes each time the token moves a Stride of its own.
- Display target HP estimates and Display target HP bar (Game settings › Target intel): Off, Contextual (once the party has learned something about the creature) or On. Until the party knows a creature's Hit Points, its bar is split into the health bands.

### Changed
- The top bar's note about an activity in progress is gone: its cards show what it holds.
- The GM's Intel panel lists each fact with its real value, what the party sees, its switch and its mask button.
- A creature's own HUD (Intel) shows a false fact's made-up value beside the real one, marked with the mask, and its eye turns red.
- Players see a creature's exact HP once the party knows its Hit Points, and Hit Points is always in the Recall Knowledge reveal order.
- The two HP settings replace Health indication and Hide health until a knowledge check passes, and start from them: Always hidden is Off, holding the band back until a check is Contextual, anything else is On.

### Fixed
- An activity or Strike used from the character sheet or a chat card ignored what the activity holds: Fracture Mountains from the sheet and then its Strike came to 3 actions. Activities used outside the HUD now hold the actions their text gives, and a held Strike or action costs nothing wherever it's rolled (Activities pay for their actions).
- Fracture Mountains and the exemplar's other transcendence actions that make a Strike with an ikon: only a Strike with that ikon (the Titan's Breaker) is the one the activity holds, from the HUD or the sheet, and its Add action card names the ikon. Used from the HUD, Fracture Mountains switches on PF2e's Fracture Mountains option, so its extra spirit damage goes on the Strike, and switches it off once the Strike is made (or the activity ends, or before a Strike it doesn't hold, or when the turn passes). Switching Fracture Mountains on in the Titan's Breaker's abilities is using it: 2 actions, the Strike held and counted as two attacks; switched off again before the Strike, its actions come back. The switch shows only on the ikon's Strikes. When the Strike's damage is rolled by hand, the option stays on until it is. Switched on on the sheet's Strike and then Striking from the HUD, the Strike is Fracture Mountains' too (its actions and its two attacks), and the option goes off after it. An unarmed ikon counts too.
- What the HUD reads from the exemplar's actions: Flowing Spirit Strike's two Strikes use the current multiple attack penalty; Sever Four Dragonfly Wings holds up to four Strikes, each after a hit, at the same penalty; Heaven Rains an Ending holds a ranged Strike against each enemy in the cone; Only You and I holds no Strike (the Strikes it names are the enemy's).
- An Add action card with a long limit (Titan's Breaker) kept "Add action" whole and shortens the limit instead.
- The Strike an activity holds (Sudden Charge's) opened on a Strike button that said 1 action and stayed open after the roll, so a second click rolled a second, paid Strike. It now says it's free; after the roll its result stays up to apply the damage, and the main button goes back to the activity instead of striking again.
- Switching off an ability that spent actions when it was switched on (Stoke the Flames) didn't give them back. Switched off on the same turn, its actions come back.
- Foundry 14 clears every token's movement history at the start of each turn. Depending on which came first, the HUD could measure the turn's moves from the wrong place, so a short move could be charged as a new Stride or not at all. The turn's moves are now measured from where the token stood when the turn began.
- With the dark panel, the rail's More menu and the creature faces in a command's choices kept the parchment's colours.

## 1.2.0

### Added
- A player list above the HUD and the exploration bar, as wide as the portrait and in the HUD's theme (PF2e Sheet's parchment and red band unless you pick another). The arrow in its header shows everyone, and minimize on the header's right hides the players, leaving your ping and FPS. Each user takes two lines, their name and then their character's, so long names wrap instead of being cut. Every other online user's ping shows beside their character (amber when fair, red when poor); your own ping and FPS sit on the bottom row. Right-clicking a user opens Foundry's own user menu, as in Foundry's list.
- Display › **Display performance information**: On, FPS only, Ping only or Off. Off shows neither.
- Display › **Display other users**: Off, Active only or All, for who the list shows. Its arrow shows everyone either way.
- Companions in combat: an animal companion, a familiar, a summoned creature or an eidolon has its own HUD on its master's turn. Their faces sit in the bar beside Held, Plan and History, with the actions they have left; a click opens their HUD, and the master's face there goes back.
- **Command** a minion: a card on the master's HUD (1 action) gives it its 2 actions for the turn and opens its HUD. On the minion's HUD, Command sits where End Turn is until it's commanded, then **Back** to the master. Undo, or deleting the command's chat card, takes it back.

### Changed
- The exploration bar's portrait is the same size as the combat HUD's.
- The bar under the cards: the category tabs, then More, then the companions' faces; Held, Plan and History at the far end, then Macros.
- The note above the cards for an activity in progress has no info icon, and Command an Animal (or a Construct, or a Thrall) no longer opens one: the actions its text lists are the creature's, not yours.

### Fixed
- The HUD and the exploration bar hid Foundry's player list, so the ping, the FPS and the other users were gone while they showed. The new player list shows them.
- Companions never entered combat mode: PF2e keeps minions and eidolons out of the combat tracker, so selecting one showed no HUD ([#4](https://github.com/Emilithe-tech/archud-pf2e/issues/4)). They now act on their master's turn by PF2e's rules. A minion has no actions until commanded, then 2, and no reactions; one that acts on its own (a mature companion, a familiar with Independent) has 1 without a command. Command an Animal commands it too. An eidolon shares its summoner's actions, reaction and multiple attack penalty.
- A companion's movement never counted: Foundry records moves only for creatures in the combat tracker, so its movement bar stayed full and its Strides cost nothing. A companion's moves are now recorded like a combatant's, spend its actions and show on Foundry's ruler, and are cleared at each turn's start and when the combat ends.
- Command an Animal from the HUD spent the action and commanded nothing. Command an Animal, Command a Construct and Command a Thrall now ask which creature when you have more than one of that kind (the targeted one is picked first). For your own animal companion or construct, Use commands it without a Nature check and opens its HUD; for a thrall, Use selects it.
- At a large HUD size the rail's tabs squeezed together and ran under the companion faces. A chosen HUD size now stops where the window runs out of room for the HUD's layout, and the tabs that still don't fit go into a **More** menu at the end of the row; the open tab always stays in the row.

## 1.1.1

### Fixed
- Recall Knowledge from the HUD on a targeted creature revealed nothing with **Recall Knowledge** reveals on: PF2e left the target and DC out of the check. The roll now uses the creature's DC (its Lore DC for a Lore skill), and a success reveals the next fact for the party.
- Block on the incoming damage card and in the Damage Queue didn't spend the creature's reaction. Blocking now spends it, adds Shield Block to History (Undo gives the reaction back), and Block isn't offered once the reaction is used.
- An action with an effect of its own, such as Raise a Shield, spent its action from the HUD but left the effect on its chat card to apply by hand, so the shield stayed down. The HUD now applies the effect and marks the card as applied.
- Rolling initiative from the exploration bar's Checks to join an encounter that hadn't started left no HUD on screen until the encounter began. The HUD now shows, waiting for the encounter, as soon as the creature joins.
- A creature with its name hidden from players showed its name in the Plan rows, the turn order tooltip, HUD chat and the Target intel notice. Players now see Unknown Creature there, as in the target panel, and PF2e's "takes damage" line in HUD chat says "the target", as PF2e's own card does.

## 1.1.0

### Added
- Initiative in the exploration bar's Checks rolls initiative when there's an encounter on the scene, and adds the character to it first. With no encounter it still shows what initiative will use.
- Deleting an action's chat card gives the action back in the HUD: its actions or reaction, and its MAP step for an attack. Damage it did stays applied, and clearing the whole chat log gives nothing back.
- GM settings › Game settings › Target intel: **Suggest the Recall Knowledge skill**, off by default. Recall Knowledge no longer stars the skill that identifies the creature, or picks it first, unless it's on: that gave away what kind of creature it is. On, everyone sees the star.
- GM settings › Game settings › Target intel: **Hide health until a knowledge check passes**, with Always approximate or Reveal with intel. Players see no health band on a creature until the party has learned something about it.
- **Damage Queue** for the GM: a button beside Plan and History, with the count of hits waiting, opens every hit waiting on any creature in the scene, oldest first: who was hit, by whom with what, the result, the damage, and Damage, Half and Double (Block when the creature can block). Applying or dismissing a hit there takes it off that creature's flag too.

### Fixed
- Recall Knowledge used without clicking a skill failed ("no skill was specified"). It now rolls the skill shown as chosen, and a macro step saved without a skill rolls the best one.
- The Half button's icon on the incoming damage card showed only its faded half.

## 1.0.2

### Fixed
- Undo takes back the damage the undone action did: Hit Points, shield and persistent damage are restored, PF2e's damage card is marked reverted, and a hit still waiting on the flag is removed. A player's undo on a creature they don't own goes through the GM.
- Undoing the hit that dropped a character removes Dying and Unconscious without adding Wounded.
- Macros roll a Strike's damage on a hit (critical damage on a critical hit), with or without ArcHUD on.
- Running the plan rolls a Strike's damage on a hit ([#2](https://github.com/Emilithe-tech/archud-pf2e/issues/2)).

## 1.0.1

### Added
- **Incoming damage.** A hit on a creature puts a flag on its portrait, above the turn tab, with the damage and how many hits are waiting. Clicking the flag slides out a card with who hit you, the result, the damage, and Damage, Half and Double (Block when you have a shield raised). Applying slides it back in and the next hit's flag comes out. Right-click the flag to dismiss a hit; Esc or the card's top row goes back to the flag. A hit applied any other way (the attacker's card, PF2e's chat card) clears from the flag too.
- **Apply damage automatically** (GM settings › Automation › Damage). Hits are applied as they're rolled, with no flag; Shield Block and reactions are left to the table.

### Changed
- Block is on the defender's card only. The attacker's result card no longer has it.

### Fixed
- Players get Damage, Half and Double on their own hits. On a creature they don't own, the GM's window applies it.

## 1.0

First release.
