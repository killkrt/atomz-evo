# Atomz Evo — Game Concept

> The game was called A-Tom until the user renamed it Atomz Evo after M5. Status: draft, concept phase. Technical choices are deliberately out of scope; they live in the [development plan](development-plan.md).
> The rules were frozen at the M2 review (27 November 2026), backed by the [balance report](balance-report.md). Any later rule change is reported as important.
> After M4 (27 November 2026) the user added a second way to win, the **points mode** (§3.6), and the count of captured pawns behind it (§3.7). Both were built in M5. The classic rules are unchanged.

## 1. Overview

Atomz Evo is a turn-based strategy game for 2 to 6 players, human or AI-controlled, played on small floating-island maps built on several height levels.

Players take turns placing pawns — glowing orbs of energy — on the cells of the map. A cell can only hold so many pawns: once it is overloaded it bursts, throwing its pawns onto the neighbouring cells and capturing them. One burst can overload the neighbours in turn, so a single well-placed pawn can sweep across the whole map in a chain reaction.

Randomly appearing spells add tactical twists. In the classic mode the last player with pawns on the map wins; in the points mode the first to capture as many enemy pawns as the island can hold wins too.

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
- The cells a cell can send pawns to are its **outlets**. Each cell has a **capacity** equal to the number of its outlets: it bursts when it holds one pawn more than it has outlets. (A variant where a cell bursts as soon as it holds as many pawns as it has outlets was tested and rejected at the M2 review: a cell with one outlet then bursts the moment a pawn lands on it, so the second player can eliminate the first on their first move.) A cell on the rim of a low basin has few outlets, a cell on open flat ground or on top of a ridge has many.
- A cell with **no outlets** (a pit surrounded by higher ground, or a cell left alone after its neighbours were destroyed) **never bursts** and can hold any number of pawns.
- High ground is therefore a strong position: it rains pawns onto the cells below and cannot be captured from below by a burst.

### 3.2 High ground as a fortress

A plateau whose cells are all owned by one player cannot be entered by opponents: they may not place pawns on occupied cells, their bursts cannot climb, and a burst cell never empties. This is intended. **Spells are the only way to crack a fortress**: Convert gives a foothold on it, Remove can empty a cell, Pulverize destroys part of it.

Known risk: if spells are too rare, a match between entrenched players can drag on. Spell frequency is the balancing lever, and self-play training will need a way to end matches that do not resolve.

- A cell is either **empty** or **owned** by exactly one player, who owns all the pawns on it.

### 3.3 Turn

- A match starts on an **empty map**. From the very first turn each player places freely, so the opening is already part of the strategy. Whoever plays first can claim the best high ground, but the balance lab found no first-player advantage, so there is no counterweight (M2 review).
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

### 3.6 Points mode

A match is played in one of two modes, chosen when setting up the match. **Classic** is the default.

- **Classic**: the last player standing wins (§3.5).
- **Points**: everything in classic still holds, including victory by being the last one standing. There is also a second way to win: the first player to reach the island's **target** of points wins at once.
- **A point is an enemy pawn captured.** When a burst captures a cell owned by an opponent, the bursting player scores one point for every pawn that was already on that cell. With Convert, they score one point for every pawn converted. Capturing an empty cell scores nothing, and so do the pawn that arrives with the burst, Remove and Pulverize. Points are never lost, not even when the board turns against the player.
- **The target is the island's capacity**: the total of the capacities of all its playable cells, which is how many pawns the island holds at rest (for example Citadel 148, Lattice 108). It depends only on the shape of the island, so every map, curated or random, has its own target. It is set when the match starts and stays the same when Pulverize shrinks the map.
- **The check works like the stop of a chain** (§3.4). It is made at the end of each wave and after a spell's effect: the wave in which the target is reached is completed, then the match ends. If several players pass the target in the same wave, which can happen only after a Pulverize, the one with more points wins. On a tie, the winner is the first of them in turn order, starting from the player who aimed the spell.
- **Eliminations come first.** At the end of a wave the players left without pawns are out before the target is checked (decided in M5, confirmed by the user at the M5 review). A player knocked out in that wave cannot win on points, and when only one player is left, they win as the last one standing, even if they also reached the target in that wave.
- In the balance lab (M5, greedy bots, [balance report](balance-report.md#points-mode-m5)) 58–98% of points matches end on points, depending on the island and the number of players, the median around turn 85–215; the rest end by elimination first. With four players the mode shortens the longest matches the most: on Archipelago the median goes from 422 turns to 241, on Sunken Garden from 327 to 137.

### 3.7 Captured pawns

In both modes the game keeps count, for every player, of the enemy pawns they have captured, counted as in §3.6. The count is kept turn by turn for the whole match. The interface shows it as charts in the match report (§8), and in the points mode the HUD shows each player's points against the target.

## 4. Spells

Every few turns, at irregular intervals, a spell appears on a random cell, **empty or occupied**, so spells stay in play even when the map is full. Spells are **visible to all players** as soon as they appear, so they become objectives to race and fight for.

- How often spells appear is set for each match: on average every 8 turns by default (normal), or every 16 or 4 turns (rare, frequent), or never. Each gap is drawn between half and one and a half times the average. At most three spells are on the map at once. Which spell appears is drawn with equal chances.
- A spell appears on a cell still in play: never on scenery or on a pulverized cell.
- A spell is activated **only by a player placing a pawn** on its cell during their turn. Pawns thrown by a burst do not activate it.
- A burst can still change who owns the spell's cell, and therefore who is able to place a pawn there and claim the spell.
- A spell **vanishes after three rounds** (a round is one turn for each player the match started with) if nobody claims it, and **spells come twice as often every 60 turns** as the match goes on (never more than one a turn). Together they make long stand-offs end: spells that stayed until claimed piled up on cells nobody wanted and stopped new ones from appearing, and many matches never ended (M2 review).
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
- Maps come from three sources: a **curated set of hand-made islands**, each with its own name and character, a **random island** mode that generates a new map for every match, and **regular islands** the player builds from a few parameters (user request after M5). Generated maps also give the AI endless variety to train on.
- **Scenery is an obstacle.** A cell taken up by trees, ruins or water is not playable: no pawn can be placed on it and it receives no pawns, so it does not count as an outlet for the cells around it. Scenery adds no rules of its own; it only shapes the map. Playable and blocked cells must be told apart at a glance.
- **Paths are decoration.** Some playable cells are paved in sand stone instead of grass, to underline an island's idea (a citadel's walls, causeways, thin paths). They play exactly like grass.
- **One summit per island.** A summit is a group of cells at one height that every other cell beside it is lower than: no burst can reach it, so a player who owns all of it can never be eliminated by a burst. An island with two summits lets two players settle on one each and never meet; only spells can then end the match. Every curated, random and regular island therefore has exactly one summit (the balance lab found islands with several summits stalling in most matches without spells).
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
- **Regular islands** are built from a shape, a size and a relief, chosen in the map browser:
  - **Shape**: rectangle, oval, diamond, cross or ring, from 4 to 14 blocks on each side. A cross has arms, and a ring walls, of a width the player sets.
  - **Relief**: flat (one level, every pawn flows every way, as on a classic chain-reaction board), pyramid (steps rising to the middle; on a ring, to the inner edge), terraces (steps along the island's longer side) or basin (steps sinking to the middle), from 2 to 5 levels, as many as the shape and size have room for.
  - They have no scenery, take 2 to 6 players, and keep the guarantees that matter for play: the island and its cells are each one piece, there are at least twelve cells (two per player for six), and there is one summit. A small summit is paved in sand stone.
  - In the balance lab, greedy bots finish every classic match on small and mid-sized regular islands, flat or with a relief. On large or deep reliefs (a 14 × 14 rectangle in five terraces, a ring or a diamond made a basin) most classic matches reach the turn limit; in the points mode every one of them ends, almost always on points. So the map browser warns, in the classic mode, when a regular island has a relief and 110 cells or more, or is a basin of 70 cells or more, that classic matches on it can stall and points matches always end (user decision: a warning, no limit on the parameters).

## 6. Players and AI

- Each of the 2–6 seats is taken by either a **human** or an **AI** player, in any combination.
- Human players share **the same device** and pass the turn to each other. There is no online play. When the turn passes from one human to another, the screen shows the next player's mark and name for a moment, without stopping play (confirmed at the M5 review: no hand-over screen to tap through).
- **Every change of turn is marked** (user request after M5), whoever plays: the player to play is ringed in their colour in the players bar, the ring slides from seat to seat, the turn bar takes their colour with a sweep of light, and the borders of their cells on the island light up in a ripple from the middle, for bots as for humans (user decision, 28 November 2026).
- **Ready-made opponents** (user decisions, 28 November 2026): the game comes with **five levels of difficulty**, which are five steps in the growth of one AI trained for a long time before release, named Level 1 to Level 5; and with two simple bots, a random one and a greedy one, which stay in match setup beside the levels (both confirmed at the M6 review). So a new player has opponents before training anything.
- The player can create **several AIs, each with its own name** and its own training history. An AI starts out clueless and gets stronger the more it trains.
- **An AI keeps five steps of its growth** (user decision, 28 November 2026). Each time it has become clearly stronger, that version of it is a new step. Five are kept, spread over its whole growth: the latest, the first one that plays sensibly, and three between. When an AI is given a seat, the player chooses which step plays, the latest unless they say otherwise, so one AI of the player's own offers easy to hard, like the five built-in levels.
- An AI **learns by playing against itself**. Training is a feature the player starts and controls, not a hidden process.
- **Watching an AI learn is central** (user decision, 28 November 2026). Training has a mode of its own in which the AI is seen playing itself on the island, at any speed from **0.5×** up to the maximum the machine allows, while its strength curve grows.
- **Training also runs without any interface**, by a command that can run unattended, for example on a server; this is how the built-in AI is made. The AIs of the two places are the same thing: an AI is exported to a file and imported from one, and a training stopped in one place goes on in the other from where it was, with its history and steps. The game itself never uses the network: the file is carried by hand.
- Different AIs can be seated in the same match to play against each other.
- **Strength is shown as a rating** (user decision at the M6 review): a number on a scale where the random bot is 0 and the greedy bot 700, the same in the AI lab, on the training screen and beside every AI seat. A rating 400 points above another wins about ten matches in eleven against it.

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
- **Every player has a colour and a symbol**: red circle, blue square, yellow triangle, aqua diamond, violet cross, magenta star. On the board a cell shows its owner by a thin border in their colour (a user decision at the M4 review: a border keeps the board cleaner than a symbol on every cell); the symbol is shown wherever the interface names a player. The colours stay distinguishable for the common kinds of colour blindness.
- **Spells on the board** are shown by a floating token with the spell's icon over a sigil on the cell, without a name label (M4 review); the interface names the spell when it is claimed.
- **Tension** (user request after M5): the more cells are one pawn away from bursting, the warmer the world: warm colours (cliffs, terracotta, stone) grow a little richer and cool ones a little quieter, the corners of the view close in, deeper and warm, and the full cells stop throbbing each on their own and throb together, to one heartbeat that quickens with the tension. The view never shakes for it (user decision: a shake would tire if it lasted); the short shake of long chain reactions stays as it is, and the tension has no sound (user decisions, 28 November 2026). It starts at about one cell in twenty and is full at one in three; it eases in and out over a second or two, gives way to a spell being aimed, and is off behind the menus and once the match is won.
- **Aiming a spell** is a moment of magic: the spell's icon is shown large, the world dims into the spell's own hue and pattern, and pointing at a target previews the spell's effect on it before it is chosen. The Pulverize preview plays the loss in a loop (user request after M5): the cell's column shakes, falls out of the island with its pawns, leaves its hole open a moment and comes back; since every cell is a target, the whole island stays muted so the hovered cell stands out.

## 8. Platform, language and sound

- Atomz Evo runs **in the browser, on desktop and tablet**, with mouse or touch. Tablets suit several humans passing one device around. Phones are not a target.
- The interface is in **English only** (confirmed by the user on 30 November 2026), and the page asks the browser not to translate it.
- A match in progress is **saved on the device** after every move and can be continued later from the title screen.
- **How to play** is a short interactive lesson on a tiny island: each rule is shown by playing it.
- The game has **sound effects** — placing, bursting, capturing, spells, elimination, victory — and **music** (user decision after M5, which replaces the earlier "no music"). The sound of a chain reaction rises as the chain grows. The music is a set of recorded tracks played one after another in a shuffled order, on every screen, at half volume by default. Music and sound effects have a volume each, and one switch silences both; a sound button on the title screen and in the match bar opens them, and so do the settings. Beside them, the title of the track playing (sliding along when it is too long for its line), a button that pauses and resumes the music, and one that skips to the next track (user request during the M6 review); the pause lasts until the page is closed.
- **Match report** (user request after M5): infographics of the match, in a technical style, full screen and scrolling, over the island, which shows through faintly and drained of its colour. It opens from the match bar at any time (the bots and the turn timer wait while it is open, user decision of 28 November 2026) and by itself when a match is won, after the board has celebrated; it holds the ways on from there (play again, new match, main menu), always in view at its foot, and closing it shows the board with the winner, the way back to it, play again and main menu. It shows the headline figures (turns, bursts, the longest and the largest chain, pawns captured, spells claimed), then the share of the island each player holds turn by turn, the hot spots of the island (where cells burst most), the captured pawns with the target in the points mode, the instability (the share of cells one pawn from bursting), every chain reaction as a seismograph, and a table of the players. Pointing at or dragging along any chart marks the same turn on all of them.
- The **title screen** shows moments of play: bots play on one island after another, and each change of island passes through a screen effect — an old television changing channel, a digital glitch, a mosaic, colour draining as on old film, a whirlpool (user request after M5). The bots behind the title make no sound; the music plays there.

## Open questions

None open. At the M6 review the user kept the rating as the measure of strength, the names Level 1 to Level 5, and the two reference bots in match setup.

Earlier questions were answered at the M2 review with the [balance report](balance-report.md): a cell bursts above its outlets; spells appear every 8 turns on average, vanish after three rounds and come twice as often every 60 turns; seat 1 needs no counterweight; Skip stays in two-player matches. The points mode was settled with the user after M4: a point is an enemy pawn captured, the target is the island's capacity, and the mode is built in M5.
