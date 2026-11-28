# Atomz Evo — AI training report (M6)

> How the learning AI was trained and measured, what was tried on the way, and how to train one elsewhere. The curve of the reference run is in [ai-training-data.md](ai-training-data.md), written by `npm run train -- --accept --wide`. The design is in the [development plan](development-plan.md#m6--learning-ai); the decisions as built are under [Technical decisions › AI](development-plan.md#ai).

## The targets and how they are measured

Fixed before the work started (development plan, M6, "How done is measured"):

- **The accept run**, `npm run train -- --accept`: a new AI from the reference seed (1) with the game's own default settings, trained for 12,288 matches, at most seven minutes; the whole command at most nine. Then 600 two-player classic matches against each reference bot (six curated islands × both seats × 50 fixed seeds); a match that reaches turn 1,000 counts as not won. Gates: at least **95% against random** and **60% against greedy**.
- **Not a lucky seed**: the same on seeds 2 and 3.
- **Rises steadily**: at least ten checkpoints; the score (the mean of the two win rates, 60 matches against each bot) averaged over three consecutive checkpoints never falls more than five points; the rank correlation between checkpoint order and score is at least 0.8.

## Result: every gate passes on three seeds

Development machine: Apple M4 (4 fast and 6 efficient cores), nine worker threads, about 2,150 training matches a minute.

The times vary with the machine's state. The same seed-2 run took 334 s of training when the machine was cool and 393 s right after an hour at full load (the weights and every number but the times were identical, as they must be); the limit is 420 s.

| Seed | vs random | vs greedy | Checkpoints | Worst fall (3-checkpoint mean) | Rank correlation | Training | Whole command |
| ---- | --------: | --------: | ----------: | -----------------------------: | ---------------: | -------: | ------------: |
| 1    | 100.0%    | **98.7%** | 11          | 0.0 points                     | 0.991            | 342 s    | 355 s         |
| 2    | 100.0%    | **93.8%** | 11          | 0.0 points                     | 1.000            | 393 s    | 407 s         |
| 3    | 100.0%    | **96.3%** | 11          | 0.0 points                     | 0.961            | 339 s    | 351 s         |

The AI goes past the greedy bot early: about 50% against it after 256 matches (20 seconds), 85% after 2,048, and 95% or more from about 8,000. Its rating keeps rising after the win rate has saturated, because it also plays its own latest step at every checkpoint.

### Beyond the gate

The accepted AI (seed 1) against the bots in matches it was not measured on. With n players, a seat that plays as well as the others wins 1/n of the matches.

| Matches                    | vs random | vs greedy | Even share |
| -------------------------- | --------: | --------: | ---------: |
| 3 players, curated islands | 100.0%    | 90.0%     | 33%        |
| 4 players, curated islands | 100.0%    | 80.0%     | 25%        |
| 6 players, curated islands | 100.0%    | 60.0%     | 17%        |
| 2 players, random islands  | 100.0%    | 98.3%     | 50%        |
| 2 players, points mode     | 100.0%    | 93.3%     | 50%        |
| 4 players, points mode     | 98.3%     | 55.0%     | 25%        |

60 matches each. One network plays every island, every number of players and both modes, well above an even share everywhere; it is weakest in the four-player points mode, where a race for points among four rewards a kind of play the curriculum shows it least (a quarter of its matches are in the points mode, a fifth have four players or more).

## What was tried

The fallback list of the plan (better cell inputs, hyperparameters, a larger network, a two-move lookahead) was not needed: the first configuration met the targets. What changed on the way was speed and measurement.

1. **The first configuration** (12 units, two rounds of messages, readout 16; λ 0.7, 5% exploration, a draw worth 0.4, Adam at 0.003, rounds of 16 matches) reached, on one thread and in two minutes on small islands alone, 100% against random and 83% against greedy (gate G1). It was kept as the default.
2. **Speed.** In the first parallel run a training match cost 187 ms on a fast core and the machine played about 1,000 matches a minute. Two changes, both exact, brought it to 88 ms and 2,200 a minute:
   - *Incremental evaluation of a turn's choices.* The choices of one turn differ from each other in a few cells, and a cell's value depends only on cells two links away; the first choice is evaluated in full and the others only where they differ. Same numbers bit for bit (a property test holds it), 3.6 times as many choices rated a second.
   - *One pass for the λ-returns.* Walking the match backwards, one forward pass of a position gives both its value, for the λ-return of the position before, and its gradient.
   The rounds of 16 matches leave the nine workers idle about 20% of the time at the end of each round (57 matches a second with no rounds at all, 39 with rounds of 16); larger rounds were not tried, since they would mean fewer optimiser steps for the same matches.
3. **The checkpoint schedule.** The first accept runs had a checkpoint every 2,048 matches, then every 1,024 (to have the ten checkpoints in seven minutes). With every 1,024, seed 3 failed the rank test (0.751) while winning 96.3% against greedy: the score saturates near 95–97% after about 3,000 matches, and most checkpoints then sat on that plateau, where their order is decided by the noise of 60 matches (about ±2 points on the score). The schedule became doubling, 0, 32, 64 … 4,096, then every 4,096: the curve is sampled the way learning happens, fast at first, and in the game the first points of the curve come within seconds. The training itself is the same (checkpoints do not change the weights), so the win rates did not change.
4. **The steps kept.** The first rule dropped, when a sixth step came, the one whose loss left the smallest sum of squared gaps between step numbers. Since a dropped step never comes back, that always dropped the step before the latest, and the middle steps froze where they were early on (a chain of 100 steps kept 3, 13, 21, 45 and 100). Judging the largest gap first keeps 3, 29, 45, 71 and 100.

## The built-in AI: five levels

The built-in AI is an ordinary profile trained by the headless command with every step kept. Its five levels are picked from the whole chain by the rule of an AI's own steps: the lowest (the first step that beats the random bot three times in four), the latest, and the three between that spread most evenly. `npm run train -- --levels --in <file> --out src/ai/builtin.json` picks them, measures them and writes the file the game loads.

The file shipped now comes from a run of 31 minutes on the development machine (seed 1, 61,440 matches, 11 steps). It was stopped when the rating had stopped rising: about 1,500 from 28,000 matches on, where the last 30,000 matches added nothing measurable. A longer run on the server can replace it without any change to the code.

| Level | Step | Matches | Rating | vs random | vs greedy | vs level below |
| ----: | ---: | ------: | -----: | --------: | --------: | -------------: |
| 1     | 0    | 0       | 256    | 84.0%     | 6.0%      | –              |
| 2     | 2    | 64      | 585    | 93.5%     | 25.5%     | 91.5%          |
| 3     | 4    | 256     | 815    | 96.5%     | 49.5%     | 74.5%          |
| 4     | 7    | 8,192   | 1307   | 100.0%    | 95.5%     | 96.0%          |
| 5     | 10   | 32,768  | 1513   | 100.0%    | 98.5%     | 75.5%          |

200 two-player matches on the curated islands for each figure. Gate G3 passes: every level beats the one below in at least 60% of its matches; level 5 beats the greedy bot by the widest margin the run reached (98.5%; the best any step showed at its own checkpoint was 98.3% in 60 matches); level 1 loses most matches to the greedy bot (it wins 6%).

Level 1 is the untrained start: it already beats the random bot 84% of the time, so by the rule it is the lowest step. The levels are spread evenly by place in the chain, not by rating, so the gap from level 3 to level 4 (about 500 rating points) is the widest: the chain gains steps fast at first and slowly later.

## Training elsewhere

The profile file is the whole state of a training, so a training goes on anywhere with Node 22.12 or newer and a copy of the repository; no package needs installing and no browser is used.

- **On a machine of your own**: `npm run train -- --in my-ai.json --out my-ai.json --minutes 120` (or `--matches 100000`). The file is written at every checkpoint (through a temporary file, so a stopped run loses at most what it played since); run the same command again to go on. A training is reproducible: the same file trained for the same number of matches gives the same weights, whatever the number of threads.
- **On the server**: the pipeline job `train` (`.gitea/workflows/train.yml`) is started by hand from the Gitea Actions page, with the hours to train and either a seed for a new AI or the path of a profile file in the repository to continue. It keeps every step and keeps the file as the artifact `ai-profile` for 30 days. The server's processor is two to five times slower than the development machine, so four hours there are roughly one to two hours here.
- **Back in the game**: import the file in the AI lab. The history, the steps and the time trained come with it; it can be trained further in the game and exported again.
- **A new built-in AI**: train with `--steps all` for as long as the rating keeps rising, then `npm run train -- --levels --in long.json --out src/ai/builtin.json`; the game loads the new file with no change to the code.
