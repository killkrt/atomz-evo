# Atomz Evo

Turn-based chain-reaction strategy game on isometric 3D maps.

- [docs/concept.md](docs/concept.md) — what the game is. Read it before proposing rules, features or scope changes.
- [docs/development-plan.md](docs/development-plan.md) — milestones, technical decisions, definition of done. Read it before starting any development work; its status table says which milestone is current.

## How the work runs

- Development is done by Claude, autonomously, one milestone at a time. The user only reviews at the end of each milestone. Do not stop mid-milestone to ask for approval or to report progress.
- **Technical questions are yours to resolve, completely.** Never ask the user a technical question and never leave one open: investigate, decide, implement. If the decision changes the plan's "Technical decisions", update that section.
- **Product and design questions go to the user**: game rules, scope, balance, look and feel. Collect them and ask them together at the milestone review, unless one blocks the work.
- **Push back on the user's ideas when they deserve it.** If a proposal or idea of the user's looks wrong, unfeasible, needlessly costly or worse than an alternative, say so plainly before acting on it, with the reason, the cost and what you would do instead. Never accept it with your head down. Once the user has heard the objection and decided, follow the decision.
- A milestone is finished only when the plan's definition of done is met and you have verified it by running the game. Work on a branch `milestone/<n>-<name>` and commit as you go; do not push or merge to `main` without the user's go-ahead.

## Independent review before handoff

Two read-only sub-agents in `.claude/agents/` check the work with fresh eyes. Use them; they are the only sub-agents this project needs. Do not split development itself across sub-agents.

- **`visual-critic`** — from M3 on, run it before the handoff of any milestone with visible changes. It does not run in M1 and M2: the greybox is thrown away in M3 and M4, so there you check readability yourself on the screenshots and do not polish.
- **`milestone-verifier`** — run it before every milestone handoff, on the final commit, after the visual critic is done.

Each reviewer runs **at most twice per milestone**: one full review, then, after you have fixed what it found, one re-check limited to those findings (give it the earlier findings, and the verifier the commit it already covered). Never run the two at the same time: both drive a software-rendered browser and slow each other down.

The milestone is ready when the verifier returns READY and the critic returns PASS. Whatever is still open after the second run is not fixed in a third round: it goes into the handoff under "what is not as planned", as does any finding you disagree with and leave.

## Reporting

- Report only what matters: unmet criteria, changes to rules or scope, risks, decisions the user has to make. No change logs, no file lists, no account of routine work.
- A milestone handoff has four parts and nothing else: how to start the game, what to look at (eight items at most), what is not as planned, the questions.

## How to ask the user questions

Every question to the user must be:

- **Interactive**: asked through the interactive question tool (`AskUserQuestion`), never as a plain list of questions in the reply text.
- **With a recommended answer**: put the recommended option first and mark it "(Recommended)".
- **With pros and cons for every answer**: each option's description states its pros and its cons, not only what it does.

## Constraints that are easy to break

- **TypeScript only**, strict. Lint and format with Biome (`typescript-eslint` does not support TypeScript 7).
- **The engine is pure and deterministic**: no DOM, no clock, no dependencies, all randomness from the seeded generator in the match state. `engine/`, `maps/`, `bots/` and `ai/` never import from `render/`, `ui/`, `audio/` or `app/`.
- **Rendering, sound and animation are driven only by engine events**, never by reading or guessing state changes.
- **All assets are procedural**: geometry, textures and sound effects are generated in code. Do not add model, texture or audio files. The one exception is the music tracks in `audio/music/`: the user adds them; never add, change or remove them yourself. The built-in AI's weights in `src/ai/builtin.json` are not an asset in this sense: they are data written by `npm run train` (user decision, M6).
- **Desktop and tablet, mouse and touch**: use Pointer Events, keep touch targets at 44 px or more, never depend on hover.
- **Interface text is English** and lives in the single strings module.
- **Client only**: no server, no network calls at run time.

## Graphics and interface quality

Visual quality is a priority of this project, not a finishing touch.

- The look of the style reference is built in M3 (the world), M4 (orbs and effects) and M5 (interface). M1 and M2 are a deliberate greybox: it only has to be readable and free of defects that get in the way of play. Do not spend review rounds refining it.
- From M3 on, never call visual work done without looking at fresh screenshots of the running game and comparing them with [docs/assets/style-reference.png](docs/assets/style-reference.png).
- The interface is clean and modern: few elements, generous spacing, restrained motion. It frames the diorama and never competes with it.
- The orbs are the only bright, glowing element on screen.

## Commands

Available from milestone M1 on:

- `npm run dev` — start the game locally.
- `npm run check` — types, lint, unit tests, benchmark. A few seconds. Must pass before any handoff.
- `npm run e2e` — the end-to-end suite (about 20 minutes). Do not run it whole locally: it runs on the Gitea pipeline (`.gitea/workflows/check.yml`) on every push. Locally, run only the tests a change touches (`npx playwright test <file> -g <name> --project=desktop`), and never edit source files while browser tests run.
- `npm run shots` — capture the screenshot set for visual review: full-size shots in `shots/`, contact sheets in `shots/sheets/`. Look at the sheets first.
- `npm run sim` — balance lab: bot matches and statistics (from M2).
- `npm run perf` — frame rate of a long chain reaction on the GPU (from M4; not part of `check`).
- `npm run train` — headless AI training (from M6).

## Documentation

- Documents in `docs/` are written in English, even when the conversation is in another language.
- When a question gets answered, update the concept document: move the decision into the relevant section and remove it from the open questions.
- Game rules belong in the concept, technical decisions in the development plan. Keep the plan's status table current.
