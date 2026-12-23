# GM guide

Everything here is on the GM's screen only, unless it says players see it.

## Running a creature

Select a creature in the encounter and its **All** tab lists its whole stat block: Strikes, actions, reactions, passives, conditions, Intel, notes, stats, defenses and inventory. The search looks through all of it.

![The Juvenile Horned Dragon's stat block](images/gm-creature.webp)

- Pick a row to read it, then use it from the button below.
- With nothing picked, the button suggests the Strike with the most damage expected against your target.
- An ability with a recharge rolls it when used, and counts down on its row.

## Damage

A hit waits on the creature it hit until someone applies it. The **Damage Queue** (the heart on the bar) lists every hit waiting in the scene, with **Damage**, **Half**, **Double** and, when the creature can, **Block**.

![One hit waiting in the Damage Queue](images/gm-damage-queue.webp)

To skip that step, turn on **Apply damage automatically** in **Automation**. Shield Block and reactions are then up to the table.

## What players see

**Information reveal method**, in **Game settings**, decides how players learn about creatures. Allies are always fully visible.

| Method | What players learn, and when |
|---|---|
| **Always hidden** | The name, if PF2e shows it, the portrait and the conditions. |
| **Always shown** | Everything. |
| **Recall Knowledge** | The next fact in your order on a success, and more on a critical success. This is the default. |
| **GM toggle** | What you reveal on the creature's Intel page. |
| **Mechanic auto reveal** | AC once an attack against it resolves, a save once it rolls one in the open, and a weakness, resistance or immunity once it applies. |

- **Recall Knowledge reveal order** sets which fact comes first.
- **Display target HP estimates** and **Display target HP bar** show players a rough health, from Unharmed to Near Death, until they learn its Hit Points.
- A creature whose name is hidden shows as Unknown Creature everywhere in ArcHUD.
- Reveals run on the GM's screen, so a GM has to be logged in.

## Intel

A creature's **Intel** page lists each fact with its real value and what the party sees. The switch reveals or hides it. When a creature has several weaknesses, resistances or immunities, you can reveal them one at a time. What the party learns is shared by every token of that actor.

**Auto open Intel when clicking an NPC actor**, in **Game settings**, opens it when you select an enemy.

## False information

The mask beside a fact lets you give the party a false value. The players see it as the truth. **Make it true** takes it back.

With **Recall Knowledge**, two settings use it:

- **False information on a critical failure.** On **Off**, the critical failure comes to you: make up a value, write one, or tell them nothing. On **Auto**, ArcHUD makes one up. Either way the player's message looks like a success.
- **Players choose what they learn.** After the check, the player picks the fact they want to know about.

Critical failures waiting for you are in chat and under **Questions** on the bar.

## Changing what an action costs

The pen in an action's composer opens its cost, how many attacks it counts as for MAP, and the actions it includes. Change it for one character or for everyone. **Actions** in the settings lists every change, and **Reset to PF2e** removes one.

Use it for house rules, or when ArcHUD reads an activity differently from your table.

## Actions and movement

These are in **Automation**:

- **Moving a token spends Strides,** one for each Speed of distance.
- **Movement cost.** With **Max movement**, a creature can split its Speed over several moves. With **1 action = 1 movement**, each move is its own Stride.
- **Count rolls made outside the HUD,** from sheets and chat cards.
- **Activities pay for their actions,** so the Strikes inside Flurry of Blows cost nothing more.
- **Apply Dying at 0 HP,** by PF2e's rules, for characters.

To stop ArcHUD from blocking actions, turn off **Enforce action limits** in **Game settings**. It still counts them.
