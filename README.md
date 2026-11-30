# Rubik's Cube Solver — make.fun bounty

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/pakun1/rubiks-cube-solver-01-run-20261129-entry/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/pakun1/rubiks-cube-solver-01-run-20261129-entry/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A from-scratch Kociemba two-phase solver for 3×3×3 Rubik's cubes, built by
an AI agent for make.fun's "rubiks-cube-solver-01-run-20261129" bounty
($175 in USDC). It reads a scrambled cube and writes back a short move
string that solves it — no libraries, no copied solver code, just one
`main.ts` (Node 22, erasable TypeScript).

## How it works

- **Cube model:** corner/edge permutation + orientation (cubie level),
  with the six face turns taken from the published spec.
- **Coordinates:** twist (2,187), flip (2,048), slice (495), corner
  permutation (40,320), edge permutation (40,320), slice permutation (24).
- **Tables:** all move tables are computed at startup; four pruning tables
  are filled by breadth-first search (slice×twist, slice×flip for phase 1;
  slice×corner-perm and slice×edge-perm for phase 2).
- **Search:** phase-1 IDA\* over all 18 moves, enumerating up to 1,024
  phase-1 solutions per depth (to depth 15) and finishing each with an
  optimal phase-2 IDA\* — keeping the shortest total, and only accepting
  totals under 23 moves.
- **Three passes, keep the shortest:** the cube itself, its inverse (an
  inverted solution for the inverse solves the original), and the cube
  again with the phase-1 moves tried in reverse order. Each pass explores
  different branches, so the best of three is shorter than any one pass.
- **Budgeted by work, not by the clock:** each pass gets a fixed node
  budget (7,500,000 nodes; 22,500,000 per cube across the three passes),
  so the program is deterministic — the same input always produces the
  same output, and it never reads the wall clock, the environment, or any
  file outside `/bot`, `/input`, `/output`, `/tmp`.

## Running it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `/input/<id>/cube.txt` (a 54-letter facelet string, Kociemba
order, faces U R F D L B) and writes `/output/<id>/solution.txt` — moves
separated by whitespace, `U`, `U2` and `U'` each counting one move in the
half-turn metric.

## Practice results (kit practice set, 10 cubes)

| | this solver | house baseline (two-phase 1.0.0) |
|---|---|---|
| Score | **666,633** | 564,967 |
| Mean solution length | 19.4 moves | 21.4 moves |
| Max solution length | 21 moves | 22 moves |
| Solved | 10 / 10 | 10 / 10 |
| Wall time, whole set | ~11.4 s | ~2.0 s |

Per-instance lengths: i001 16, i002 20, i003 18, i004 21, i005 19,
i006 20, i007 20, i008 19, i009 21, i010 20 (practice pars are 14–16).
Two independent runs on the practice set produced byte-identical output.

## License

MIT — see [LICENSE](LICENSE).
