# Changelog

Versions are X.Y.Z: Y goes up for new features, Z for bug fixes. Changes not released yet go under the next version's heading.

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
