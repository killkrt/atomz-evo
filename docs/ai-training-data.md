# AI training data

Written by `npm run train -- --accept`. The reading of it is in [ai-training-report.md](ai-training-report.md).

Seed 1; network 12 units × 2 rounds, readout 16; 12,288 training matches; 9 workers; 361 s in all.

## Strength curve

Each checkpoint: 60 two-player matches against each bot on the curated islands (fixed seeds), 100 against the latest step.

| Matches | Time (s) | vs random | vs greedy | vs latest step | Rating | New step |
| ------: | -------: | --------: | --------: | -------------: | -----: | -------: |
| 0 | 2 | 86.7% | 1.7% | – | 256 | 0 |
| 32 | 6 | 95.0% | 18.3% | 85.0% | 506 | 1 |
| 64 | 10 | 90.0% | 28.3% | 69.0% | 585 | 2 |
| 128 | 15 | 96.7% | 33.3% | 68.0% | 658 | 3 |
| 256 | 22 | 100.0% | 53.3% | 79.0% | 815 | 4 |
| 512 | 31 | 100.0% | 50.0% | 51.0% | 777 |  |
| 1024 | 47 | 100.0% | 56.7% | 77.0% | 914 | 5 |
| 2048 | 74 | 100.0% | 85.0% | 83.0% | 1129 | 6 |
| 4096 | 126 | 100.0% | 86.7% | 49.0% | 1099 |  |
| 8192 | 235 | 100.0% | 95.0% | 76.0% | 1307 | 7 |
| 12288 | 342 | 100.0% | 96.7% | 51.0% | 1306 |  |

## Final evaluation

600 two-player classic matches against each bot (six curated islands × both seats × 50 seeds): **100.0%** against random, **98.7%** against greedy.

- PASS against random: 100.0% (at least 95%)
- PASS against greedy: 98.7% (at least 60%)
- PASS checkpoints: 11 (at least 10)
- PASS the score averaged over three checkpoints falls by at most 0.0 points from its best (at most 5)
- PASS rank correlation of checkpoint order and score: 0.991 (at least 0.8)
- PASS training time: 342 s (at most 420)
- PASS whole command, final evaluation included: 355 s (at most 540)

## Beyond the gate

| Matches | vs random | vs greedy | Games each |
| --- | ---: | ---: | ---: |
| 3 players, curated | 100.0% | 90.0% | 60 |
| 4 players, curated | 100.0% | 80.0% | 60 |
| 6 players, curated | 100.0% | 60.0% | 60 |
| 2 players, random islands | 100.0% | 98.3% | 60 |
| 2 players, points mode | 100.0% | 93.3% | 60 |
| 4 players, points mode | 98.3% | 55.0% | 60 |

With n players a seat that plays as well as the others wins 1/n of the matches.
