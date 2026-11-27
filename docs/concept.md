# A-Tom — Game Concept

> Working title. Status: draft, concept phase. Technical choices are deliberately out of scope; they live in the [development plan](development-plan.md).
> Items marked **(assumption)** are not yet confirmed; they and the points still to tune are listed in [Open questions](#open-questions).

## 1. Overview

A-Tom is a turn-based strategy game for 2 to 6 players, human or AI-controlled, played on small floating-island maps built on several height levels.

Players take turns placing pawns — glowing orbs of energy — on the cells of the map. A cell can only hold so many pawns: once it is overloaded it bursts, throwing its pawns onto the neighbouring cells and capturing them. One burst can overload the neighbours in turn, so a single well-placed pawn can sweep across the whole map in a chain reaction.

Randomly appearing spells add tactical twists, and the last player with pawns on the map wins.

## 2. Design pillars

- **One action per turn.** A turn is a single decision: where to place one pawn. The rules fit on one page.
- **Chain reactions are the show.** A quiet board can flip in one move. Building up, timing and triggering cascades is the heart of the game.
- **The map matters.** Cells have different capacities depending on their neighbours, and multi-level terrain creates chokepoints, strongholds and fragile edges.
- **A world worth looking at.** Maps are small, warm, hand-sized dioramas the player can rotate and tilt.
- **An AI you can watch learn.** AI opponents are trained by self-play, and the training itself is something the player can observe.

## 3. Core rules

### 3.1 Board

- The map is a set of **cells** arranged on a square grid. Cells may sit at different **heights**, so a map can span several levels.
- Two cells are **side by side** when they are next to each other along one of the two grid axes (no diagonals).
- **Pawns only travel level or downhill, never uphill.** A cell can send pawns to a side-by-side cell at the same height or lower, however big the drop, but not to a higher one. Between two cells at the same height the link works both ways; between a high and a low cell it works one way only, from high to low. There are no stairs or ramps.
- The cells a cell can send pawns to are its **outlets**. Each cell has a **capacity** equal to the number of its outlets **(assumption)**: it bursts when it holds one pawn more than it has outlets. A variant where a cell bursts as soon as it holds as many pawns as it has outlets is being evaluated (see [Open questions](#open-questions)). A cell on the rim of a low basin has few outlets, a cell on open flat ground or on top of a ridge has many.
- A cell with **no outlets** (a pit surrounded by higher ground, or a cell left alone after its neighbours were destroyed) **never bursts** and can hold any number of pawns.
- High ground is therefore a strong position: it rains pawns onto the cells below and cannot be captured from below by a burst.

### 3.2 High ground as a fortress

A plateau whose cells are all owned by one player cannot be entered by opponents: they may not place pawns on occupied cells, their bursts cannot climb, and a burst cell never empties. This is intended. **Spells are the only way to crack a fortress**: Convert gives a foothold on it, Remove can empty a cell, Pulverize destroys part of it.

Known risk: if spells are too rare, a match between entrenched players can drag on. Spell frequency is the balancing lever, and self-play training will need a way to end matches that do not resolve.

- A cell is either **empty** or **owned** by exactly one player, who owns all the pawns on it.

### 3.3 Turn

- A match starts on an **empty map**. From the very first turn each player places freely, so the opening is already part of the strategy. Known risk: whoever plays first can claim the best high ground.
- Players act in a fixed order, and seat 1 always plays first, also when a match is restarted.
- On their turn, a player places **one pawn** on a cell that is either empty or already owned by them. Cells owned by an opponent cannot be chosen.
- Passing is not allowed. The one exception is forced: a player who has no cell left to play on (every cell still on the map is owned by someone else, which only spells or a player's first turn can bring about) loses that turn.
- By default there is no time limit. A **turn timer** can be switched on when setting up a match; when it runs out, a pawn is placed at random for that player. Aiming a spell (§4) is a decision of its own with a fresh timer; if that one runs out, the target is drawn at random too.

### 3.4 Overload and chain reaction

- A cell **bursts** when its pawns **exceed** its capacity. It sends one pawn to each of its outlets and **keeps the rest**, so a burst cell stays owned by its player. Example: a cell with 4 outlets holds up to 4 pawns; the 5th makes it burst, 4 pawns leave and 1 stays.
- A chain reaction runs in **waves**: every cell over capacity at the start of a wave bursts in that wave, and the cells it overloads burst in the next one. A cell that received several pawns in one wave can hold more than its capacity plus one; it keeps the rest after bursting and, if it is still over capacity, bursts again in the next wave.
- Every cell that receives a pawn from a burst becomes owned by the bursting player, **together with all pawns already on it**.
- A receiving cell may itself become overloaded and burst, and so on. The chain reaction is fully resolved before the next player's turn.
- The chain reaction stops if only one player is left in the match. The check is made at the end of each wave, so the wave in which the last opponent falls is completed. Players who have not yet played their first turn still count as in the match.
- **Endless chains.** In an area that pawns cannot leave (a basin, or a lower level that higher ground pours into), a chain reaction can come back to a position it has already been in, and would then repeat forever. When that happens the chain stops, and every cell still over its capacity keeps only as many pawns as its capacity; the extra pawns are lost. So at rest no cell ever holds more pawns than it can hold, except when a chain stopped because the match was won. In play this happens often on maps with several levels: once an enclosed area is full, every pawn added to it is lost.

### 3.5 Elimination and victory

- A player who has no pawns left on the map is **eliminated**.
- A player cannot be eliminated before having played their first turn.
- The last player standing **wins**.

## 4. Spells

Every few turns, at irregular intervals, a spell appears on a random cell, **empty or occupied**, so spells stay in play even when the map is full. Spells are **visible to all players** as soon as they appear, so they become objectives to race and fight for.

- How often spells appear is set for each match: on average every 16, 8 or 4 turns (rare, normal, frequent), or never. Each gap is drawn between half and one and a half times the average. At most three spells are on the map at once. Which spell appears is drawn with equal chances.
- A spell appears on a cell still in play: never on scenery or on a pulverized cell.
- A spell is activated **only by a player placing a pawn** on its cell during their turn. Pawns thrown by a burst do not activate it.
- A burst can still change who owns the spell's cell, and therefore who is able to place a pawn there and claim the spell.
- A spell stays on its cell until someone activates it **(assumption)**. The balance lab tested spells that vanish after a few rounds and come more often as the match goes on; the match setup offers both ("Spells last: until claimed / 3 rounds", where a round is counted as one turn per seat the match started with; see [Open questions](#open-questions)).
- The placement that claims a spell, and any chain reaction it starts, resolve first. Then, if the match is not over, the same player aims the spell, still in the same turn.
- Spells that need a target can be aimed at **any cell on the map**, including the fortified high ground: Remove at any cell holding pawns, the player's own included; Convert at any cell of an opponent; Pulverize at any cell still on the map, empty or own included. Scenery cannot be aimed at.
- A spell that has no possible target when it is claimed (Convert before any opponent owns a cell) is lost without effect.
- A player left without pawns by a spell is eliminated, under the same rule as in §3.5: never before their first turn.

| Spell         | Effect                                                                                 |
| ------------- | -------------------------------------------------------------------------------------- |
| **Skip**      | The next player in turn order still in the match loses their turn.                     |
| **Remove**    | Remove one pawn from a cell chosen by the player.                                      |
| **Pulverize** | A cell chosen by the player is removed from the map for good, together with its pawns. |
| **Convert**   | All pawns on a cell chosen by the player become the player's own.                      |

Consequences of Pulverize:

- Cells that had the pulverized cell as an outlet lose one point of capacity, and burst at once if they are now over it.
- The map changes shape and shrinks during the match; it can even be split into separate pieces.
- When cells of several players burst at once after a Pulverize, they burst in turn order, starting from the player who aimed it.
- A spell waiting on the pulverized cell is lost with it. A cell left with no neighbours to send to never bursts again (§3.1).

The list of spells is expected to grow.

## 5. Maps

- Maps are compact floating islands made of cubic blocks, developed over **multiple height levels**. Levels are separated by plain drops: there are no stairs or ramps.
- The map shape is part of the strategy: plateaus, terraces, basins and narrow ridges produce cells with very different capacities, and height decides which way pawns can flow.
- Maps come from two sources: a **curated set of hand-made islands**, each with its own name and character, and a **random island** mode that generates a new map for every match. Generated maps also give the AI endless variety to train on.
- **Scenery is an obstacle.** A cell taken up by trees, ruins or water is not playable: no pawn can be placed on it and it receives no pawns, so it does not count as an outlet for the cells around it. Scenery adds no rules of its own; it only shapes the map. Playable and blocked cells must be told apart at a glance.
- **One summit per island.** A summit is a group of cells at one height that every other cell beside it is lower than: no burst can reach it, so a player who owns all of it can never be eliminated by a burst. An island with two summits lets two players settle on one each and never meet; only spells can then end the match. Every curated island, and every random island, therefore has exactly one summit (the balance lab found islands with several summits stalling in most matches without spells).
- **The curated islands**, each built around one idea:

  | Island        | Idea                                                                 | Players |
  | ------------- | -------------------------------------------------------------------- | ------- |
  | Citadel       | A walled plateau in the middle rules the plain (plateau fortress).   | 2–4     |
  | Terraces      | Broad steps down a hillside, each pouring onto the one below.        | 2–6     |
  | Sunken Garden | High ground rings a sunken floor that nothing climbs out of (basin). | 2–4     |
  | Long Ridge    | A narrow ridge with one peak splits a high plain from a low one.     | 2–4     |
  | Archipelago   | Small isles joined by single-file causeways: every link a chokepoint. | 2–6     |
  | Lattice       | Thin paths hold the island together: fragile to Pulverize.           | 2–4     |

- **Random islands** are drawn from a seed for a given number of players, with guarantees: the island and its playable cells are each one piece; there are at least six playable cells per player plus twelve; there are at least three height levels and no level holds more than 60% of the cells; there is one summit.

## 6. Players and AI

- Each of the 2–6 seats is taken by either a **human** or an **AI** player, in any combination.
- Human players share **the same device** and pass the turn to each other. There is no online play.
- The player can create **several AIs, each with its own name** and its own training history. An AI starts out clueless and gets stronger the more it trains, so difficulty comes naturally from picking a lightly or heavily trained AI as opponent.
- An AI **learns by playing against itself**. Training is a feature the player starts and controls, not a hidden process.
- Training matches can be **watched live**, at a speed from **0.5×** up to the maximum the machine allows.
- Different AIs can be seated in the same match to play against each other.

## 7. Look and camera

Style reference: [assets/style-reference.png](assets/style-reference.png)

![Style reference](assets/style-reference.png)

- **Isometric view** of a 3D map. The camera can be **rotated** around the map and **tilted**.
- **Blocky, low-poly diorama**: the world is built from chunky cubes with slightly bevelled, hand-painted-looking faces.
- **Floating islands** in a soft, hazy sky, with clouds below and smaller islets in the distance.
- **Warm, muted palette**: lime and moss greens for grass, dusty pink and terracotta for cliffs, sand-coloured stone for paths and ruins, turquoise for water, pale teal for the sky.
- **Scenery**: stylised conifers, cube bushes, ruined arches and towers, water channels ending in waterfalls that pour off the island's edge, birds in the distance. The stairs visible in the reference image are **not** part of the game.
- **Soft lighting**, gentle shadows, no harsh contrast: calm and inviting even while the board is exploding.
- **Pawns are orbs of energy**, glowing in their player's colour like unstable atoms. The number of orbs on a cell must be readable at a glance, and a cell close to bursting should look visibly unstable. The orbs are the one bright, abstract element set against the natural diorama.

## 8. Platform, language and sound

- A-Tom runs **in the browser, on desktop and tablet**, with mouse or touch. Tablets suit several humans passing one device around. Phones are not a target.
- The interface is in **English only**.
- The game has **sound effects** — placing, bursting, capturing, spells, elimination, victory — and **no music**. The sound of a chain reaction rises as the chain grows.

## Open questions

No design question is open at the moment. Still to be confirmed or tuned, at the M2 review; the balance lab's evidence and recommendation for each is in the [balance report](balance-report.md):

- **Burst threshold** — a cell bursts at its number of outlets plus one (current rule), or at its number of outlets. With the second rule a cell that bursts with exactly that many pawns empties and becomes free, so high ground is no longer a closed fortress (§3.2), a cell with a single outlet bursts as soon as a pawn is placed on it, and an endless chain that is cut leaves each cell one pawn below its number of outlets. Lab: the second rule ends many matches on the second player's first move; keep the current rule.
- **Long matches** — with the rules as written, many bot matches never end, on every island. Lab: make spells vanish after three rounds and come twice as often every 60 turns; together they end every match.
- **Spells stay until activated** — the point marked **(assumption)** in §4. Lab: no, they vanish after three rounds (see the previous point).
- **Spell frequency** — how often spells appear. It decides how long a fortress can hold and how long matches last (see [High ground as a fortress](#32-high-ground-as-a-fortress)). Lab: on average every 8 turns.
- **First-player advantage** — whether free placement on an empty map needs a counterweight (for instance rotating who starts). Lab: no counterweight needed.
- **Skip with two players** — in a two-player match Skip amounts to an extra turn for whoever activates it. Lab: keep it; it is the least decisive of the four spells.
