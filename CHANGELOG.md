# Changelog

Versions are X.Y.Z: Y goes up for new features, Z for bug fixes. Changes not released yet go under the next version's heading. The release workflow uses the tagged version's section as the GitHub release notes.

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
