# Atomz Evo — Balance report (M2, points mode M5)

> What the balance lab says about each open question of the [concept](concept.md#open-questions), and what it recommends. The numbers come from [balance-data.md](balance-data.md): 226 rule configurations, 200 bot matches each, on the six curated islands and on random islands (`npm run sim`). **Decided at the M2 review (27 November 2026): every recommendation below was adopted.**

## How to read it

- Every match is played by the reference bots. The **greedy** bot looks one choice ahead and maximises its pawns minus everyone else's; it beats the random bot in 95–100% of matches. It plays sensibly but does not plan, so it is a stand-in for real players: the numbers show how the rules behave, not how strong human play feels. The final balance check, with trained AIs, is in M7.
- A match that reaches 1,500 turns is counted as **not resolved**. A turn is one player's move, so 1,500 turns is 750 rounds with two players.
- With 200 matches, a win share is within about ±7 points of its true value for two players and ±5 for four.

## Findings that shaped every test

- **Islands with more than one summit stall.** A summit is a group of cells at one height with only lower cells around it: no burst can reach it. A player who holds a whole summit can never be eliminated by a burst. With two summits, two players settle on one each and never meet. On the first versions of Long Ridge (two peaks) and Archipelago (five isles with a peak each), 52% and 82% of two-player matches without spells never ended; on random islands, 79%. Every curated island now has exactly one summit, and the random island generator guarantees it. Without spells, the curated islands now resolve in 93–100% of matches; random islands without spells still leave 23–27% unresolved, so spells stay the way out of long stand-offs.
- **Spells that stay until claimed pile up.** A spell that lands on a cell nobody wants to play (an opponent's cell, a full cell that would burst) stays there, and once three such spells sit on the map no new spell can appear. The fortresses that only spells can crack then hold forever.

## Recommendations

### Long matches, and whether spells stay until claimed

**Recommendation: spells vanish after three rounds, and come twice as often every 60 turns.** Both parts are needed.

| Rule (spells every 8 turns at the start) | Not resolved, by map (2 players) | Median turns |
| ---------------------------------------- | -------------------------------- | ------------ |
| Spells stay until claimed (current)      | 5–61%                            | 131–1500+    |
| Expire after 3 rounds                    | 0–8%                             | 138–405      |
| Come faster every 60 turns               | 16–65%                           | 131–1500+    |
| **Both**                                 | **0%**                           | **119–232**  |

With four players the picture is the same: 6–55% unresolved today, 0% with both parts (median 172–422 turns, 90% of matches within 604). Expiry alone still leaves up to 11% of four-player matches unresolved; the ramp alone makes things worse, because it only adds spells to a map that is already full. Six rounds instead of three works almost as well (0–2%).

A turn limit that ends the match on pawn count would also always end matches, but it rewards hoarding over the chain reactions the game is about, so it is not recommended.

### Default spell frequency

**Recommendation: on average every 8 turns ("Normal").**

With the remedy above, every frequency from 16 to 4 turns resolves all matches. Every 8 turns gives about 30–70 claimed spells per two-player match, so spells are a constant part of play, with seat shares of 44–53% for the first player. Every 4 turns tilts two-player matches toward the first player (58–64% wins on every island), because whoever moves first reaches the early spells first. Every 16 turns plays like the game without spells for long stretches.

### Burst threshold

**Recommendation: keep the current rule (a cell bursts when its pawns exceed its outlets), and do not offer the other as an option.**

With the other rule (a cell bursts as soon as its pawns equal its outlets), a cell with a single outlet bursts the moment a pawn lands on it, so the second player can capture the first player's only pawn on their very first move. On five of the seven kinds of island, 18–72% of matches are over before every player has moved twice (0–1% with the current rule). With three or four players it punishes seat 2, who wins only 10–17% of matches on Terraces, Lattice and random islands, and on Sunken Garden it leaves 22–31% of matches unresolved. Offering both would also mean training every AI twice.

### First-player advantage

**Recommendation: no counterweight.**

Seat 1 wins 43–55% of two-player matches, 28–40% of three-player, 20–33% of four-player and 14–24% of six-player matches, with and without spells: within the noise of an even split on every island. The one exception is very frequent spells (every 4 turns), which the recommended frequency avoids.

### Skip in two-player matches

**Recommendation: keep Skip with two players.**

With two players, Skip gives its claimer two turns in a row. It is not more decisive than the other spells: among decided matches, the player who claims a Skip goes on to win 54–60% of the time, against 55–69% for Remove, Pulverize and Convert. Leaving Skip out changes neither match length nor the seat split beyond noise.

### Points mode (M5)

**Finding: the points mode works as intended on every island; no change recommended.** The mode and its target were decided with the user after M4 (concept §3.6); the lab checks how they behave. Greedy bots, the game rules, 200 matches per row ([balance-data.md](balance-data.md#points-mode)).

| Island | Won on points (2 / 3 / 4 / 6 players) | Median turns, classic → points (2 players) | Median turns, classic → points (4 players) |
| --- | --- | --- | --- |
| Citadel | 83 / 91 / 92% | 153 → 118 | 189 → 124 |
| Terraces | 89 / 94 / 97 / 94% | 186 → 110 | 242 → 126 |
| Sunken Garden | 93 / 98 / 98% | 224 → 128 | 327 → 137 |
| Long Ridge | 73 / 89 / 92% | 127 → 108 | 172 → 115 |
| Archipelago | 58 / 77 / 70 / 63% | 232 → 161 | 422 → 241 |
| Lattice | 72 / 89 / 81% | 162 → 108 | 304 → 159 |
| Random islands | 75 / 86 / 91 / 97% | 119 → 84 | 249 → 123 |

- **Most matches end on points**, the more so with more players, and the rest end by elimination first. Every match resolves.
- **Matches get shorter, and more even in length.** The median falls by a quarter to a half, and the 90th percentile falls more: on Sunken Garden with four players from 604 turns to 166. Archipelago keeps the longest points matches (90th percentile 296–557 turns), because its chokepoints slow captures: it is also the island where the target is reached least often.
- **No seat is favoured**: the seat shares stay within the noise of an even split, as in the classic mode.
- The greedy bot does not aim for points; players who race for the target will reach it sooner. The check with trained AIs is in M7.

## Decided without the user

- **One summit per island** (see above): a rule for designing maps, not a game rule. It is recorded in the concept, §5.
