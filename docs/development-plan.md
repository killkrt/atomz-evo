# Atomz Evo — Development Plan

> Companion to the [game concept](concept.md). The concept says **what** the game is; this plan says **how and in what order** it gets built.
> Development is done entirely by Claude Opus. The user reviews the result once, at the end of each milestone.

## Status

| #   | Milestone                                                     | What the user gets to review                              | Status      |
| --- | ------------------------------------------------------------- | --------------------------------------------------------- | ----------- |
| M1  | [Playable core](#m1--playable-core-greybox)                   | A hot-seat match with the core rules on grey blocks       | Done        |
| M2  | [Complete game](#m2--complete-game-spells-maps-bots)          | Every rule, real maps, bot opponents, balance data        | Done        |
| M3  | [The diorama](#m3--the-diorama)                               | The world in its final look                               | Done        |
| M4  | [Energy and chain reactions](#m4--energy-and-chain-reactions) | Orbs, bursts, spells and sound in their final form        | Done        |
| M5  | [Interface and game flow](#m5--interface-and-game-flow)       | The whole game from title screen to victory screen        | Done        |
| M6  | [Learning AI](#m6--learning-ai)                               | AIs that are created, trained, watched and played against | Done        |
| M7  | [Polish and release](#m7--polish-and-release)                 | The release candidate                                     | Not started |

The order is a user decision: rules first, then graphics, then AI. Until M6, the reference bots from M2 fill the AI seats; from M6 they stay as opponents beside the built-in AI's five levels and the player's own AIs (user decisions at the M6 planning).

## 1. How the work runs

- **One milestone at a time, autonomously.** Opus works through a whole milestone without asking for approval along the way. Work happens on a branch `milestone/<n>-<name>`; after the user approves, it is merged to `main` and tagged `m<n>`.
- **Technical questions are never sent to the user.** Opus resolves them fully: investigate, decide, implement. If a decision changes something in [Technical decisions](#2-technical-decisions), that section is updated in the same change.
- **Product and design questions go to the user, interactively**, following the rules in `CLAUDE.md`. They are collected and asked together at the milestone review, unless one blocks the work, in which case it is asked at once. Each milestone below lists the questions it is expected to raise.
- **A milestone is done when** all of the following hold:
  - `npm run check` passes (types, lint, unit tests, benchmark), and the end-to-end suite passes on the Gitea pipeline.
  - Every "Done when" point of the milestone is met and has been verified by running the game, not assumed.
  - For anything visible, Opus has looked at fresh screenshots of the running game. From M3 on it judges them against the [style reference](assets/style-reference.png); in M1 and M2 the world is a greybox that M3 and M4 replace, so it is judged for readability only and is not refined.
  - The independent reviewers agree: the `milestone-verifier` sub-agent returns READY and, from M3 on and when anything visible changed, the `visual-critic` sub-agent returns PASS. Both are read-only agents defined in `.claude/agents/`; they re-check the work from scratch instead of trusting the developer's account. Each runs at most twice per milestone, a full review and one re-check of its own findings, and never at the same time as the other; what is still open after the second run is reported in the handoff instead of being fixed in a further round.
  - Nothing in scope is left as a stub or a placeholder.
  - The concept and this plan are up to date (status table included).
- **The review handoff is short.** It contains only:
  1. How to start the game (one command).
  2. What to look at: a checklist of at most eight things.
  3. What matters and is not as planned: unmet criteria, scope changes, risks, rule edge cases found.
  4. The product questions, asked interactively.

  No change logs, no file lists, no account of routine work.

## 2. Technical decisions

All of these are settled. Versions are the current ones at planning time (November 2026); take the latest compatible release when scaffolding.

### Platform

| Area               | Decision                                                                                                                          | Why                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Delivery           | Static web app, client only. No server, no accounts, no network calls at run time.                                                | The game is local by design; a static build can be hosted anywhere. |
| Devices            | Desktop and tablet browsers, mouse and touch, landscape and portrait, from 768 px wide. Phones are not a target.                  | User decision. Tablets suit pass-the-device play.                   |
| Input              | Pointer Events for everything, so mouse and touch share one code path. Touch targets at least 44 px. Nothing may depend on hover. | Tablet support from day one instead of a retrofit.                  |
| Browsers           | Current Chrome, Edge, Safari (macOS and iPadOS) and Firefox.                                                                      | Evergreen only; no legacy work.                                     |
| Interface language | English only. All visible text lives in one typed strings module; no i18n library.                                                | User decision. One module keeps a later translation cheap. The page opts out of browser translation (`translate="no"`), which replaces the text nodes React updates and leaves text stale. |
| Offline            | Installable PWA that works offline (`vite-plugin-pwa`), added in M7.                                                              | Everything is local anyway.                                         |
| Hosting            | Out of scope. `npm run build` produces a static `dist/`.                                                                          | Nothing in the game depends on where it is hosted.                  |

### Tooling

| Area                  | Decision                                                                                                  | Why                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Language              | TypeScript 7, `strict` plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. ES modules only. | User requirement; strictest settings catch engine bugs early.                                 |
| Runtime and packages  | Node 22.12 or newer, npm.                                                                                 | Already installed; no extra tool needed.                                                      |
| Build                 | Vite 8.                                                                                                   | Standard, fast, first-class Web Worker support.                                               |
| Lint and format       | Biome 2. Type checking by `tsc --noEmit`.                                                                 | `typescript-eslint` does not support TypeScript 7; Biome does not depend on the compiler API. |
| Unit tests            | Vitest 5, with `fast-check` for property tests.                                                           | Rules are best tested by properties (conservation, determinism).                              |
| End-to-end and visual | Playwright, plus `@axe-core/playwright` from M5. The whole suite (about 20 minutes in a software-rendered browser) runs on the Gitea pipeline, `.gitea/workflows/check.yml`, on every push (user decision after M5); locally only the tests a change touches are run. | Drives the real game and produces the screenshots Opus reviews; the long suite does not hold up development. |

### Architecture

```
src/
  engine/   rules, state, events, random numbers — pure TypeScript
  maps/     map format, curated islands, random island generator
  bots/     reference bots (random, greedy)
  ai/       network, board encoding, self-play trainer, evaluation, AI profiles — pure (M6)
  app/      stores, match controller, persistence, strings, training service and its workers (M6)
  render/   three.js scene: camera, terrain, scenery, orbs, effects
  audio/    synthesised sound effects, and the music player
  ui/       React screens, HUD, design-system components
tools/      balance lab, headless training, screenshot scripts (Node)
tests/e2e/  Playwright
```

- **The engine is pure and deterministic.** It has no dependencies, touches no DOM and no clock, and runs unchanged on the main thread, in Web Workers and in Node. `engine/` imports nothing; `maps/` and `bots/` import only `engine/` (and `maps/`), and `ai/` also the reference bots, its opponents in evaluation matches; none of them may import `render/`, `ui/`, `audio/` or `app/`. An automated check enforces this (`tests/unit/architecture.test.ts`, part of the unit tests); it also bans the DOM, the clock and `Math.random` in those folders, and model, texture and audio files anywhere in the source.
- **All randomness comes from seeded generators** (spell spawns, random islands, timer placements, bot choices). The match state holds the generator for spell spawns and timed-out turns; a random island has its own seed (its map id is `random-<players>-<seed>`); a bot draws from a generator of its own, seeded from the match seed and its seat, and never from the match state's, so a match is fully reproduced by its seed, map and list of moves without the bots. Replays, tests and bug reports rely on this.
- **A move produces a list of events** (pawn placed, cell burst, pawn transferred, cell captured, player eliminated, spell spawned, and so on). Rendering, sound and the match log are driven only by these events. The engine can also run with events switched off, for speed.
- **The engine is fast.** State is held in flat typed arrays. Budget: at least 100,000 moves per second on one core in Node on a 6×6 map with events off, checked by a benchmark. The AI and the balance lab depend on it.
- **Chain reactions resolve in waves.** Every cell that is over capacity at the start of a wave bursts in that wave; the next wave handles the cells this overloaded. A burst moves exactly one pawn to each outlet and leaves the rest on the cell; a cell still over capacity bursts again in the next wave. When cells of different owners burst in the same wave (only possible after a Pulverize), they are resolved in turn order starting from the active player. Waves are also the beat of the animation and the sound.
- **Endless chains are detected by position.** During a chain the engine keeps an incremental 53-bit hash of every cell's owner and count and records it after each wave, with a packed copy of the position; when a hash repeats and the copies match exactly, the chain is cut as the concept describes (§3.4). The check costs nothing on moves without a chain, and it makes "every chain reaction ends" hold by construction.
- **Application state** lives in Zustand stores. A match controller owns the engine state, feeds events to the renderer and waits for the animation before accepting the next move.
- **Persistence** is local: IndexedDB (through `idb`) for AI profiles, settings and the autosave of the match in progress.
- **A debug interface** (`window.__atom`, development builds only) loads any map, seed or position and steps the game. End-to-end tests and screenshot scripts use it to reach a given situation deterministically. Its `idle()` resolves once the animation has finished and the camera has settled, so tests can click on a cell's real screen position. `npm run shots` writes its images to `shots/`, which is not committed: every shot at full size, and the whole set again on contact sheets in `shots/sheets/` (stills four to a sheet, frame sequences nine to a sheet, each tile captioned with its file name), so that a review reads a handful of images instead of several dozen. From M4 the set also holds orb close-ups and zoomed frame sequences of a small burst, a long chain, each spell from claim to effect, and the victory; the debug interface reports what every cell shows, the sounds played and the CPU time of recent frames, and can fast-forward and switch reduced motion.
- **Map format, version 2** (M2): two layers of rows, one character per grid position. `heights`: a digit is the height of a block, `.` is no block. `scenery`: `.` leaves the block playable, `t` `b` `r` `w` put trees, bushes, ruins or water on it. A map also carries an id, a name, a one-line description of its idea and the supported player counts. The engine sees only the playable cells, so scenery needs no rule of its own; the renderer draws every block. Names and descriptions are map data, like the map itself, not interface text.
- **Dressing layer** (M3): an optional third layer of rows says how the renderer dresses a block and has no effect on play (a test checks that the board is the same with or without it). On a playable cell `s` paves it in sand stone; on ruins `a` `o` `l` build an arch, a tower or a low wall; on trees a digit is the number of trees; `.` lets the renderer choose from a hash of the map id. The curated islands are dressed by hand, so their paving follows each island's idea (the Citadel's walls, the Archipelago's causeways, the Lattice's thin paths). The generator dresses random islands from a seeded stream of its own, after the island is drawn, so heights and scenery, and with them the balance data, are unchanged: a small summit, single-file corridors and a path or two (the longest straight runs of four or more cells at one height) are paved, ruins and trees get a style.
- **Match rules are a value** (`MatchRules`, `src/engine/rules.ts`) fixed when the match starts: burst threshold, mean spell interval, spell lifetime, most spells at once, Skip with two players, spell ramp, and, from M5, the mode (classic or points, concept §3.6). Every rule variant the balance lab compares is one of these, and the match setup builds one.
- **Captured pawns and points live in the match state** (M5). A typed array holds each player's enemy pawns captured (concept §3.6), updated wherever a `captured` event with an owner or a `converted` event is produced. It is kept even with events off, so bots, the balance lab and the AI see it. The state holds the points target, fixed at creation from the island's total capacity. In the points mode the engine checks the target at the end of each wave and after a spell's effect, next to the one-player-left check, and ends the match with a `won` event that says the match was won on points. The per-turn history the charts need is kept by the match controller in `app/`, from the events, so the engine state stays a fixed size. The balance lab reports, for the points mode, the share of matches won on points and the median turn.
- **A spell's target is a second choice in the same turn.** After a placement that claims a spell with a target, the state waits (`pending`) and the same player's next choice is the target; `legalMoves` lists the possible targets. Bots, the timer and the future AI treat a target exactly like a placement.
- **Capacity is part of the match state**, not of the board: Pulverize removes a cell and lowers its neighbours' capacity. A cell's limit (the most pawns it holds at rest) follows from its capacity and the burst threshold.
- **The balance lab** (`npm run sim`) runs bot matches on worker threads, one fewer than the cores. Every configuration plays the same seeds, so two rule variants meet the same random islands and the same bot dice. A match that reaches 1,500 turns counts as not resolved. It writes `docs/balance-data.md`; the reading of it is `docs/balance-report.md`.
- **Reference bots** (`src/bots/`): random (a uniform legal choice) and greedy (the choice after which its own pawns minus every opponent's are highest, looking through a spell's target; ties broken at random). Bot turns wait 650 ms at animation speed 1 so a human can follow them.
- **The end-to-end bot matches are seeded.** The debug interface can fix the seed of the next match started from the setup panel; the test picks, for each island, the seed whose match ends soonest when the human seat follows the greedy suggestion, so that every curated island is played from setup to victory through the real interface in a bounded time.
- **Versions** follow semantic versioning, from v1.1.0 (the first version given a number). `version` in `package.json` is the only source: Vite writes it into the build as `__APP_VERSION__` (`src/app/version.ts`), and the title screen shows it on a paper band wrapped round the top-left corner of the screen (user request; the top-right corner holds the sound button). Each release is a git tag `vX.Y.Z` on `main`.
- **Code that Node runs directly.** Tools (`tools/*.ts`) run with Node's built-in type stripping, so there is no build step for them: relative imports carry the `.ts` extension and TypeScript is set to `erasableSyntaxOnly` (no enums, namespaces or parameter properties).
- **Browser tests cover the interface, not the maps.** The browser used by the tests draws the 3D scene in software, so a whole match costs 15 to 40 seconds. A path through the interface is therefore played in full once per device (a hot-seat match and one bot match from setup to victory); what differs from map to map is checked without a browser, by unit tests that play whole bot matches on every curated island, plus one short browser test that starts each island from the setup panel and plays a few moves by pointer.
- **The benchmark is part of the check.** `npm run bench` plays random moves on the 6×6 flat map with events off and fails below 100,000 moves per second; `npm run check` runs it.
- **Shadows are soft and rendered on demand.** Variance shadow maps (soft edges, no seams), re-rendered only when the terrain changes (a block crumbling away) or the light turns with the camera, not every frame; this keeps the software renderer used by tests and screenshots fast. Orbs cast no shadows (from M4 they are lights), so a chain reaction never redraws the shadow map. Swaying trees keep their still shadow. PCF filtering was tried with the final lighting in M3 and rejected: in three.js r187 its wide soft radius smears dithered streaks across tall scenery. After the M4 review the world shader gives cast shadows a cool blue-violet tint, as deep as the palette's `light.shadow` says (faces merely turned away from the sun keep the plain fill light), and the shadow edges were tightened (blur radius 4 on the high tier, 3.5 on medium), so trees, ruins and steps cast shadows that read like the painted ones of the style reference instead of a faint grey blur.
- **The camera frames the island in the space the interface leaves free.** Interface panels report the screen area they cover, and the orthographic frustum is fitted to the island's outline as seen from the current angle and offset so the island sits in the rest, easing when panels appear or go.
- **Camera controls** (M3, `render/camera.ts`): one-finger or left-button drag turns (free) and tilts (0.66 to 1.30 rad), and coasts to a stop after a quick release; the wheel and a pinch zoom (0.8× to 3.2×) towards the pointer; a two-finger drag or a right-button drag moves the view, never further than the island's radius, and the view drifts back to the middle when zoomed out to 1×. A reset button in the HUD eases back to the default view. The camera counts as settled for `idle()` only when it has stopped coasting, easing and resetting.
- **The world is built as merged, vertex-coloured geometry** (M3, `render/world/`). One mesh holds every block of the island, one every tree, bush and ruin, one the water and one the waterfalls; colours, per-face variation and ambient occlusion are baked into the vertices, so the whole diorama costs a handful of draw calls. A level is 0.5 block widths high. Blocks have a bevelled top, cliff courses one level high with a drip of moss under the grass, and an underside that hangs deeper towards the middle; pulverizing a cell rebuilds the island mesh without it. Things far from the island or deep below it fade into the sky colour (a haze computed per pixel from the distance to the island, which works with the orthographic camera, unlike depth fog). Distant islets and birds are laid out beside and behind the island as seen from the default camera and turn with the camera, so they never cross the board. Decorative outcrops (narrow mossy rock pillars one or two levels below the rim, carrying trees, bushes or ruins) are added around the outside of every island from a hash of its id; they are not part of the map and are drawn so that they can never be mistaken for a cell. Ground under trees and bushes is a darker forest floor for the same reason. The outlet notches on the cell tops are faint on open ground and clearer on owned, hovered and pressed cells. The user confirmed both the outcrops and this behaviour of the notches at the M3 review.
- **The key light turns with the camera** (M3): the sun keeps its place as seen by the viewer (high on the left, a little in front), so every side of an island is lit like the style reference; the shadow map is redrawn only on the frames where the view turns. Scenery casts shadows but takes none, because self-shadowing washed out the tall ruins. Ambient motion (water, waterfalls, clouds, birds, trees) runs on one clock, which the debug interface can stop for still images.
- **Orbs and effects** (M4, `render/orbs.ts`, `render/fx.ts`). Orbs are self-lit spheres floating just above the cell, in the faces of a die for one to four pawns, four and one on top for five or more; from five pawns the cell also shows its count as a number (only cells without outlets hold more than four at rest). The cluster turns slowly; a cell one pawn away from bursting spins faster, trembles and throbs, and its owner border thickens. Spell tokens carry the spell's icon and no name label (M4 review); Pulverize shows a solid block split open with chips flying, after its first icon (a cube outline with a crack) read as a parcel. Bursts, landings, sparks, rings, dust and fireworks are particles in two instanced layers (one in the air, one on the ground) moved by the animation clock, so they freeze with it for frame sequences; a pulverized block breaks into instanced chunks that fall into the clouds. Waves last 460 ms × 0.9 per wave (never under 110 ms). Fast-forward multiplies the animation clock by four for the rest of the move. Reduced motion keeps every step but drops trembling, spinning, trails, sparks and fireworks.
- **Settings** (M4, `app/settings.ts`): animation speed (slow 0.6×, normal, fast 1.8×), reduced motion (from the system preference until set), volume and mute, kept in IndexedDB through `idb`.
- **What the board shows is tested against the engine** (M4): the renderer reports what each cell shows (pawns drawn or labelled, owner colour, spell, outlet notches, full frame), and an end-to-end test plays a three-player match with frequent spells, comparing it with the engine state after every animation, at speed, fast-forwarded, with reduced motion and instantly.
- **Design tokens** (M3): `app/palette.ts` holds the world palette, the lighting, the player colours and symbols, and the interface colours; the renderer is built from it and it writes the interface colours as CSS variables at start-up.
- **Player colours and symbols** (M4): red `#ff4d26`, blue `#58a8ff`, yellow `#ffd23f`, aqua `#3fe8d4`, violet `#8b5cff`, magenta `#b83db0`, with the symbols circle, square, triangle, diamond, cross and star. The colours were chosen by measuring, not by eye: every pair stays at least 0.12 apart in OKLab with normal vision and under simulated protanopia, deuteranopia and tritanopia (Machado et al. 2009), and each stays clear of grass, stone, cliff and water; `app/palette.test.ts` holds them to it (the M3 colours fell to 0.003 for deuteranopes). On the board each owned cell carries a thin border in its owner's colour, thicker with a faint wash when the cell is one pawn away from bursting; the symbols (circle, square, triangle, diamond, cross, star) are drawn as SVG in the interface wherever a player is named (`render/symbols.ts`). In M4 the symbols were also painted on the cells; the user chose the border instead at the M4 review, to keep the board cleaner.
- **Design system** (M5, `ui/kit/`, tokens in `ui/styles.css` and `app/palette.ts`): a type scale of seven steps (caption 12, small 13, body 15, lead 17, title 21, headline 30, display 76 px), the interface colours (ink, soft and faint ink, panel, surface, lines, accent, danger for the timer's last seconds, the dialog scrim; the hue of each spell's magic comes from the world palette as `--spell-<kind>`), three radii (control 14, card 20, panel 28 px), two shadows, and the components Button, Panel, Dialog, Slider, Toggle, Segmented, SeatCard and Toast. Every control is at least 44 px; one focus ring serves them all.
- **Title reel** (after M5): behind the title screen the controller shows a reel of moments of play. The first scene is the island of the current setup; the next ones are the other curated islands in turn, each from a seeded greedy-bot position further into a match (never left with a spell waiting for its target) and seen from another angle. Greedy bots play a move every 1.1 s, animated as in a match but without sound; a move that would win ends the scene instead. Every 11 s a scene change (`render/transition.ts`) takes the view to the next island: the renderer drives it on real time, swaps the island at its half, while nothing of the old view shows, and resolves when it has cleared. The five looks (television, glitch, mosaic, film, whirlpool) are drawn by the output pass as it reads the frame, which already carries the look of a long chain: one pass, no extra render target. The television sinks into dark, the others into the sky's haze, so the dark title stays readable. The low tier, which draws straight to the screen, uses a cover quad that fades to the same colour through a little static; reduced motion always uses the film look, which does not move. Leaving the title stops the reel: a change under way drops its swap and clears off the next screen. The debug interface holds the reel (screenshots hold it), steps a change, and reports the scene on show; `npm run shots -- --only=reel` captures every look as a frame sequence.
- **Screens** (M5): the interface state holds the screen on show (`title`, `setup`, `maps`, `match`, `lesson`); the match screen covers the HUD, the pause menu and the victory with its summary. Screens fade in and out with Motion; panels report the space they cover from their layout, not their transform, so the framing does not follow an animation. Wide screens (1,024 px and up) put the menu panels on the right and the title on the left; narrower ones use a sheet at the bottom.
- **The camera between menu and match** (M5): behind the menus the view eases lower and further out (`MENU_POSE`) and turns slowly on the ambient clock, so a still frame stays still; starting a match keeps the view and eases it into the default one, and leaving a match eases it back out. The slow turn never counts as an unsettled camera.
- **Map browser** (M5): cards with a drawn isometric miniature of each island (SVG from the map data, in the world palette), its idea, player counts and, in the points mode, its target. The island chosen is shown live in the 3D scene behind the panel, turning slowly: the live 3D preview. Random islands are generated once per seed and player count and cached.
- **Regular islands** (after M5, user request; `maps/regular.ts`): a shape (rectangle, oval, diamond, cross, ring), a size of 4 to 14 blocks a side, the width of a cross's arms or a ring's walls, and a relief (flat, pyramid, terraces, basin) of 2 to 5 levels. The parameters are the whole island and its map id spells them out, `regular-<shape>-<width>x<depth>[-t<thickness>]-<relief>[<levels>]` (for example `regular-ring-10x10-t3-pyramid3`), so a save, the debug interface and the balance lab use it like any other id; parameters out of range are brought within it (a cross gets arms wide enough for twelve cells, levels no more than the shape has room for, flat ground where a relief cannot be built), and an id not written the one way its island is names no island. Pyramid and basin heights follow each block's distance from the open sky around the island (a ring's hole does not count, so a ring rises to or sinks from its inner edge); the basin counts diagonal steps too, so the rim of an oval or a diamond stays one piece and is a single summit. A unit test builds every one of the islands the parameters can name and checks that the island and its cells are each one piece, the cell count, the levels and the single summit. In the map browser the regular island is a card beside the random one; choosing it opens an editor below the cards (shape as outlines, sliders for the sizes and levels, the relief as a segmented choice with relief choices the shape cannot take disabled). The interface state keeps the parameters as the player set them, so a choice the current shape cannot take comes back when it can. `regularStallRisk` holds the rule for the stall warning (concept §5), fitted to a sweep of greedy-bot matches with normal spells on every shape from 6 to 14 blocks a side: it flags 76 of the 78 islands where a quarter of the classic matches or more reached 1,500 turns.
- **Autosave and resume** (M5, `app/autosave.ts`): a match is saved as its setup, seed and list of choices (a cell, or -1 for a timed-out turn) in the `saves` store of the IndexedDB database (version 2) after every move, and removed when the match ends. Resuming replays the choices with the engine; a bot seat is asked for its choice before each of its recorded moves, so its own generator is where it was and it goes on to play the same. A save that no longer replays is dropped.
- **Pause** (M5): stops the bot and the turn timer (keeping the time left) and the renderer's animation and ambient clocks; Escape pauses and resumes.
- **The match record** (M5, `app/record.ts`, extended for the match report after M5): the captured pawns of every player after each turn, the spells claimed (by kind) and the turn each player went out, every chain reaction (turn, player, bursts, waves, pawns captured; a spell aimed after the placement joins its turn's chain), the bursts of each player and of each cell, the cells pulverized and the pawns lost to cut chains, all taken from the events of every move (and of the replay on resume). After each turn it also keeps a snapshot of the board read from the match state: cells and pawns per player, cells one pawn from bursting, cells left. Unit tests hold it to the engine turn by turn. The charts are drawn from it in SVG, at the width they are shown at.
- **The lesson** (M5, `app/lesson.ts`, island `maps/lesson.ts`): seven steps on a 4 × 3 island with two levels, a tree and a pit. Each step loads a position, marks the cells to play with a slow pulse (`setHints`), accepts only those (the controller's `restrict`), and is done when the events of the move show its rule.
- **Keyboard** (M5): every control is a native button or a radio group with arrow keys; dialogs trap focus and give it to their main action. The board takes the focus too: the arrow keys move a cursor to the nearest cell in that direction on screen, whatever way the camera is turned, and Enter or Space places a pawn.
- **Hand-over** (M5): when a human's turn follows another human's, a card with the next player's mark and name and a thin frame in their colour show for 1.5 s; they never take the pointer.
- **Change of turn** (after M5, user request): in the players bar the seat to play sits on a pill ringed in its colour, which slides to the next seat (a shared Motion layout); the turn bar is ringed in the colour of the player to play, a band of that colour sweeps across it, and their mark springs in. On the island the renderer takes the engine's `turn` event as a step of its own: the new player's cells get a rim of light in their colour, a band running out from the middle of the island and fading in 1.1 s on the animation clock (with reduced motion, an even glow).
- **Tension** (after M5, user request): the renderer counts, on the board it shows (built from events), the cells one pawn from bursting among the cells left; the share maps to a tension of 0 at 5 % and 1 at 32 % (smoothstep), eased in real time over about a second, held at 0 behind the menus and once the match is won, and drowned by a spell being aimed. The world grade (`uTension` in `GRADE_PARS`), on the island only (the sky and the clouds keep their colour, after the visual review found a sepia wash), then raises the saturation of warm colours (red above green: cliffs, stone) by up to 50 % and warms them slightly, and lowers that of cool ones by up to 8 %; the vignette closes in towards a slightly warmer shade, breathing with a heartbeat; the bloom rises by up to 10 %; and the full cells, which throb each to their own rhythm, are drawn towards one shared heartbeat (a strong and a soft beat, 0.8 to 1.5 beats per second with the tension) on the ambient clock, so it stops when paused. No shake (user decision). With no tension the grade is exactly what it was, so the island baselines are unchanged.
- **Match report** (after M5, user request; `ui/report/`): a full-screen Radix dialog (focus trapped, Escape closes) over a dark field of 86 % with a fine measuring grid and `backdrop-filter: saturate(0.12) blur(3px)`, its cards nearly opaque, so the game shows through faintly and without colour, never competing with the charts; the HUD and the board's count labels fade out under it. Its own inks (`night*` in `app/palette.ts`) keep text off the player colours, which mark data only. During a match the controller holds the match while it is open (`openReport`/`closeReport`: bots and the turn timer wait, the timer keeps the time it had left, a move being shown plays out); the renderer is not paused, so the island behind keeps moving. When a match is won the summary opens it after the 1.7 s celebration, with the actions in a bar that stays at the foot of the view; closing it leaves a bar with the winner, the way back to the report, main menu and play again. The charts share one turn axis and one cursor (pointer move, press or drag; touch scrolls vertically); with no cursor they show the latest turn, and each card prints its values at the cursor, so nothing depends on hover. Long matches are drawn at no more than 260 turns per line.
- **Aiming a spell** (M5 review, reworked after it): while a spell waits for its target the whole view takes on the spell's magic, in a pale hue of its own (`spells` in the world palette: moonlight for Remove, lilac for Convert, embers for Pulverize). The turn bar takes a wash of the hue and says "Spell active" beside a large medallion of the spell standing out of its top, a ring of runes turning slowly round it; a thin frame in the hue runs round the view. The world is muted by a colour grade every world shader ends with (`GRADE_PARS` in `render/world/materials.ts`, shared uniforms): saturation, a mask of grid squares that keep their colour (the spell's targets), the muted parts tinted towards the hue, and the spell's own pattern drifting over the island (motes of light that wink out, slow spiral arms, smouldering cracks). Wisps of the hue drift in from the edges of the view (`render/aura.ts`, a quad drawn over the vignette that mixes towards the hue and never adds light, so it works on every tier and nothing but the orbs blooms). Orbs, owner borders and marks are not world materials, so they keep their colour. Faces on a square's border (cliffs, steps) stay muted. **The target under the pointer, the keyboard cursor or a pressed finger previews the effect**, drawn from the board the renderer shows, not from the engine: Remove lifts the top orb out of the cluster, pale and shrinking, with rings rising from the cell; Convert turns the orbs and border to the aiming player's colour, flicking back to the owner's now and then (never half way, since a blend reads as a third player), over a whirl on the cell; Pulverize sinks and shakes the orbs over cracks glowing in the cell and hides the outlet notches lost with it. With reduced motion the patterns stand still. With no spell aimed and saturation 1 the grade is the old clamp exactly, so the island baselines are unchanged.
- **Hover** (M5 review): the cell under the pointer (or the keyboard cursor, or a pressed cell) gets a soft warm wash of light, and its outlet notches are drawn as long dark arrows reaching over the edge into each neighbour and nudging outwards: where its pawns would fly if it burst. Notches are drawn after the cell marks. Touch has no hover; a press shows the same.
- **Long chain reactions** (M5 review, made stronger at the user's request): from the fourth wave on, a chain charges the scene: the world grade rises a little in saturation (up to +10 %: more turned the grass acid and hid yellow owners), the bloom grows (up to +20 %), and each wave shakes the view by up to about 8 px, stronger the longer the chain and the more cells burst together. On the HDR tiers the output pass itself (`CHAIN_PARS` in `render/post.ts`; a separate full-screen pass dropped frames in `npm run perf`, folded in it keeps 60 fps; while nothing is charged it reads the frame as before) sends a ring of light in the chain player's colour, bending the image slightly, out from the middle of each wave's bursts, and lets that colour glow in from the edges, sky corners included (user decision after the visual review: kept although a light colour such as yellow gives the sky corners a warm cast; a colour split was tried and read as a misprint); the charge is cleared when the match is won, so the celebration keeps its own light; the low tier keeps the grade and the shake only, and reduced motion keeps only the colour from the edges. The shake moves the projection only for the frame being drawn (picking and the camera rig never see it), runs on the animation clock so frame sequences repeat, and is off with reduced motion and while paused.
- **Scores during a match** (M5 review): pointing at the players bar with a mouse shows every player's captured pawns (their points) over the turns, the summary chart drawn live from the match record; a tap on the bar, or the chart button beside pause, keeps it open, and a tap elsewhere closes it. Until someone has a third of the target, the scale follows the scores and the target is given in the title.
- **Graphics setting** (M5): the settings add a quality choice (auto, high, medium, low); auto keeps the automatic tier and its step-down.
- **Full screen** (user decision after M6, `ui/fullscreen.ts`): a switch under the graphics setting puts the whole page in full screen through the Fullscreen API (prefixed on older iPadOS) and follows the browser when it is left another way. It is not kept between visits, since entering full screen needs a gesture. iPhone browsers have no Fullscreen API for pages, so there the switch is not shown; on an iPhone full screen comes only from the installed PWA (M7).
- **Accessibility is tested** (M5): `@axe-core/playwright` checks every screen (WCAG 2.1 A and AA and best practices) at both viewports, with the size of every control.
- **Quality tiers** (M3, `render/quality.ts`). A device starts on a tier from its kind: touch-only devices or four cores or less start on medium, two cores or 2 GB on low, the rest on high; it steps down a tier by itself when the median frame of two seconds is slower than 45 frames per second. `?quality=high|medium|low` in the address, or the debug interface, fixes a tier.

  | Tier   | Pixel ratio up to | Shadow map | Cloud puffs | Islets | Birds | Bloom |
  | ------ | ----------------- | ---------- | ----------- | ------ | ----- | ----- |
  | High   | 2                 | 2048       | 22          | 6      | 7     | On    |
  | Medium | 1.5               | 1024       | 14          | 4      | 5     | On    |
  | Low    | 1                 | 512        | 7           | 2      | 3     | Off   |

- **The frame budget is tested** (M3): an end-to-end test fills every cell of every curated island and reads draw calls and triangles of a frame that also redraws the shadows, from two camera angles, at the high tier. At M3 the worst island took 17 draw calls and about 190,000 triangles; at M4, with the bloom passes and the final orbs (which no longer go through the shadow pass), it takes 30 draw calls and about 105,000 triangles.
- **The frame rate of a long chain is measured on the GPU** (M4): `npm run perf` plays a chain of 138 bursts (Citadel, every cell full) at normal speed and high tier in a browser on the machine's GPU, and fails if the median frame is slower than 60 fps or more than 5% of frames take over 25 ms. It is not part of `npm run check`, because the software renderer of the tests cannot measure a frame rate. On the development machine (Apple M4) it holds 60 fps with at most 1.5% slow frames, and a frame costs about 0.5 ms of CPU; the limit is the GPU, which is why the high tier uses 2× rather than 4× multisampling (4× dropped a quarter of the frames at a pixel ratio of 2).
- **Visual regression baselines** (M3): an end-to-end test compares every curated island at the start of a match with a reviewed image, at the high tier and with ambient motion stopped (`tests/e2e/__screenshots__/`, tolerance 1% of pixels). They are test records, not game assets; the architecture test allows PNG files in that folder only. After an intended visual change they are regenerated with `npx playwright test tests/e2e/world.spec.ts --update-snapshots` and reviewed before they are committed.

### Graphics

| Area              | Decision                                                                                                                                                                                                         | Why                                                                                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Renderer          | three.js with `WebGLRenderer` (WebGL 2), written as an imperative scene module. Not react-three-fiber, not WebGPU.                                                                                               | The scene is small and tightly choreographed. WebGL 2 runs on every target, including the headless browser used for screenshots, and is the best-documented three.js path. |
| Camera            | Orthographic, orbiting the island: free rotation, limited tilt, zoom, automatic framing of the map.                                                                                                              | Isometric look with the rotate and tilt the concept asks for.                                                                                                              |
| Assets            | **Fully procedural.** Blocks, scenery, sky, textures and orbs are generated in code. No model or texture files, and no audio files except the music tracks the user adds in `audio/music/` (user decision). The only other binary assets are self-hosted fonts and SVG icons. The built-in AI's weights (`src/ai/builtin.json`, M6) are data written by the training command, not an asset drawn by hand.                               | Opus can author and refine everything itself; results are reproducible from a seed; the download stays tiny.                                                               |
| Hand-painted look | Bevelled block geometry, per-face colour variation, vertex-colour gradients and ambient occlusion baked into vertices.                                                                                           | Gets the reference look without painted textures.                                                                                                                          |
| Glow              | HDR pipeline with three.js's own `EffectComposer` and `UnrealBloomPass` (M4, `render/post.ts`): the scene is drawn into a half-float target with 2× multisampling; the bloom threshold is taken on the brightest channel rather than luminance, so a red or blue orb glows as much as a yellow one; a custom tone curve leaves every value up to 1 as it is and brings brighter ones back with their hue, running towards white only for the hottest cores. World materials are clamped just below 1, so only the orbs and their effects bloom. The low tier draws straight to the screen with the same curve and no bloom. A soft vignette (`render/vignette.ts`, after the M4 review) darkens the corners towards a cool shade: a screen-filling quad drawn last and multiplied onto the frame, so it looks the same on every tier. | Orbs are the one bright element; the built-in passes always match the three.js version.                                                                                    |
| Performance       | 60 fps on desktop. Budget per frame: at most 150 draw calls and 300,000 triangles, using instancing and merged geometry. Quality tiers (pixel ratio, shadow resolution, bloom) chosen automatically for tablets. | Opus cannot test on a real tablet, so fixed budgets stand in.                                                                                                              |

### Interface

| Area       | Decision                                                                                                                                                                                | Why                                                                 |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Framework  | React 19, rendered as a DOM layer above the canvas.                                                                                                                                     | Crisp text and accessible controls; the 3D scene stays independent. |
| Styling    | Tailwind CSS 4 with design tokens as CSS variables, shared with the 3D palette.                                                                                                         | One source for colours, so world and interface match.               |
| Components | Radix primitives (the `radix-ui` package) for the dialog, switch and slider; Motion for transitions; Lucide icons. The segmented control is our own radio group (M5): Radix's moved focus without moving the choice under test. No tooltips: nothing depends on hover (the scores chart opens on pointing as a shortcut; a tap or its button opens it too). | Accessible behaviour for free; the look stays our own.              |
| Typeface   | Figtree, a geometric sans, self-hosted from `@fontsource-variable/figtree` (one variable woff2 bundled by Vite; no network at run time).                                              | One typeface, legible at small sizes.                                |
| Look       | Clean and modern: few elements, generous spacing, soft translucent panels, one geometric sans typeface, restrained motion. The interface frames the diorama and never competes with it. | User requirement.                                                   |

### Audio

Sound effects are synthesised in code with the Web Audio API (`audio/sound.ts`). No sound effect comes from a file. The pitch of bursts rises wave by wave through a chain reaction, up a pentatonic scale so long chains stay consonant, and a wave with many bursts plays one fuller sound instead of many at once. Each animation step announces a cue (`render/cues.ts`) as it starts and the sound follows the cues, so it lands with the picture and comes only from engine events. The audio context starts on the first user gesture, as browsers require: it is listened for on `pointerdown`, `pointerup`, `touchend`, `click` and `keydown`, because a finger's `pointerdown` is no gesture for audio (HTML spec, WebKit), so on iOS a tap counts only from its `pointerup` on. A context iOS left `interrupted` is resumed by the next gesture too.

Music (user decision after M5, `audio/music.ts`): the tracks in `audio/music/` (MP3 and AAC) play one after another in a shuffled order, reshuffled at each round. They are found with `import.meta.glob('…/*.{mp3,m4a}', { query: '?url' })`, so a track added to or removed from the folder needs no code change, the title shown is the file name without its extension, and the build emits each as a file of its own and nothing is downloaded when the page opens: a track is fetched only when it starts, by one `<audio>` element that streams it. The element plays through the sound effects' audio context (`createMediaElementSource`) into a gain of its own, not through the effects' compressor, because iPadOS ignores the volume of a media element. The music starts with the first gesture, fades in, and pauses (so it stops streaming) while the page is hidden or the music is silent; a track the browser cannot decode is skipped.

Player settings: the volume of the music (default 50%) and of the sound effects (default 70%), each heard as the square of the slider, and one switch that silences both. A sound button (`ui/SoundControls.tsx`, a Radix popover) on the title screen and in the match bar holds the same controls as the settings dialog: the switch, the two volumes, and under the music volume the title of the track with a pause button and a next-track button (`MusicPlayer.setPaused` and `skip`; the panel follows the player through `useSyncExternalStore`). A pause stops the element, so nothing streams; skipping while paused plays again. A title too long for its line slides slowly to its end and back, resting at each end (CSS, still and cut with an ellipsis under reduced motion). The debug interface reports the track playing and every track asked for, so a test checks that nothing streams before the first gesture.

### AI

| Area                        | Decision                                                                                                                                                                                                                                               | Why                                                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Learning method             | Self-play with temporal-difference learning, TD(λ), on a value function. To choose a move the AI simulates each legal move with the engine and picks the resulting position it rates best. A spell with a target is a second choice made the same way. | Proven for games of this kind, light enough to train in a browser, and it gets stronger gradually, which is exactly the "pick a lightly or heavily trained AI" idea. |
| Network                     | A small message-passing network over the board graph: cells are nodes, outlets are directed links, weights are shared by all cells, and the result is pooled into the winning chance of one player. Cell inputs are expressed relative to that player. | It works unchanged on any map shape and size, on several levels, on maps that shrink after Pulverize, and with 2 to 6 players. One AI can play everything.           |
| Implementation              | Own minimal code on `Float32Array` (forward pass, backpropagation, Adam). No machine-learning library. Gradients are verified against numeric differences in tests.                                                                                    | The networks are tiny; the code runs identically in Workers and Node and adds no heavy dependency.                                                                   |
| Where it runs               | A pool of Web Workers (two fewer than the available cores, M6). The main thread only renders. A Node command runs the same trainer headless. Everything that learns or plays is pure code in `ai/`; the pools, the clock and the storage are thin adapters in `app/` (Web Workers) and `tools/` (Node worker threads). See [M6](#m6--learning-ai) for the design fixed at planning. | The interface stays smooth while training; Opus can verify learning without a browser.                                                                               |
| Matches that do not resolve | Training matches have a turn limit and end as a draw.                                                                                                                                                                                                  | Fortress stalemates must not stall training (see concept §3.2).                                                                                                      |
| Measuring strength          | Regular evaluation matches against the reference bots and against the AI's own earlier snapshots, giving a strength curve.                                                                                                                             | The player sees the AI learn; Opus gets objective acceptance numbers.                                                                                                |
| Storage                     | Weights and training history per AI in IndexedDB; export and import as a file.                                                                                                                                                                         | AIs are the player's creations and must survive.                                                                                                                     |

As built in M6 (format 1, frozen at gate G2):

- **Network** (`ai/net.ts`): each cell's 18 inputs go through one layer of 12 units; two rounds of messages follow, each adding to a cell's units `relu(A·self + B·¼Σ outlets + C·¼Σ inlets + b)` (a residual step, so a cell keeps what it knew), with separate weights for outlets and inlets; the cells are pooled by mean and by maximum, joined by 19 inputs about the whole position, and read out through 16 units into one logit. 1,837 weights. Activations are kept in doubles; the weights are a `Float32Array` in the game and the headless command and a `Float64Array` in the gradient tests.
- **Inputs** (`ai/encode.ts`), all relative to the player whose chance is asked: per cell, its outlets, whether it never bursts, its height within the island, the spell on it, and for its owner (the player, an opponent, the opponent to move) whether it is there, its pawns, and whether it is one or two pawns from bursting; for the position, whose turn it is, the spell waiting for its target, players left, the shares of pawns and cells of the player and of the strongest opponent, whether the player has played, the opponents who have not, the island's size, the turn, the mode and, in the points mode, the player's and the best opponent's points as shares of the target. A spell that appeared at the end of the simulated turn is left out.
- **Rating a turn's choices incrementally**: the first open position after a choice is evaluated in full and kept as a reference; every other choice differs from it in a few cells, so only the cells a change can reach in two rounds are recomputed. The result is the same number bit for bit (a test holds it to that); it rates a turn's choices 3.6 times faster, and the network is the whole cost of a move.
- **Learning** (`ai/selfplay.ts`, `ai/trainer.ts`): λ = 0.7; 5% of self-play choices explore at random; a draw at the turn limit (6 turns per cell, at least 120) is worth 0.4; the loss is the cross-entropy between a position's value and its λ-return, computed walking back through the match so one forward pass gives both the value and the gradient; Adam at a rate of 0.003; rounds of 16 matches, one step each.
- **Curriculum** (`ai/curriculum.ts`): half the matches on small regular islands (4 to 7 blocks a side, any shape and relief), 35% on the curated islands, 15% on random islands; 70% with two players, 12% each with three and four, 3% each with five and six; a quarter in the points mode. Every match is a function of the AI's seed and its number.
- **Strength** (`ai/evaluate.ts`, `ai/coordinator.ts`): a checkpoint plays 60 two-player classic matches against each bot and 100 against the latest step on the curated islands, both seats, on fixed seeds (the same at every checkpoint); evaluation matches end at turn 1,000 without a winner. The rating is the maximum-likelihood Elo rating of those results with random at 0 and greedy at 700 (greedy beats random 97–100%), half a win and half a loss added against each opponent so a sweep stays finite. Checkpoints fall at 0 matches, then 32, doubling up to 4,096, then every 4,096: the curve is read on the scale learning happens on, and in the game the first points come within seconds. (Every 1,024 matches was tried first: the score saturates near 95% after about 3,000 matches, and so many points on a flat stretch made the rank test of the accept run measure noise; it failed on one seed out of three.) In the game (user decision) the coordinator caps the spacing at 2,048 matches, so the curve gets a new point about every two minutes for about a tenth of the training speed; checkpoints change no weights, so this leaves the result of a training unchanged, and the headless command keeps the profile's plan.
- **Steps kept** (`ai/profile.ts`): when a sixth step arrives, the step between the lowest and the latest whose loss leaves the smallest largest gap between the step numbers goes (then the smallest sum of squared gaps). Judged by the squares alone, the step before the latest was always the one to go and the middle steps froze where they were early on (a chain of 100 kept 3, 13, 21, 45, 100; the largest gap first keeps 3, 29, 45, 71, 100).
- **Throughput** on the development machine (Apple M4, nine workers): about 2,200 training matches a minute with the default mix; one evaluation of a Citadel position takes 48 µs, and a turn's choices are rated at about 74,000 a second. `npm run bench` holds the network to at least one full evaluation per 225 engine moves, measured in the same run (about 10,000 a second on the M4). The budget is relative because an absolute one does not travel: the Gitea runner (i5-10400) is 2.3 times slower at both and stopped at 9,000 against a fixed 10,000, while the ratio of the two rates is the same on both machines (about one evaluation per 111 moves).
- **Watching while training** (`npm run perf -- --training`, Apple M4, eight workers training): 60 fps at 1× and at the maximum, with 0.0% and 0.8% of frames over 25 ms, on an otherwise idle machine (with a video playing in another window it fell to a quarter of frames late). The game trains on two fewer workers than the cores, not one fewer: with one fewer the browser's own drawing found no core free and missed frames. The training screen shows the island from the menus' farther view, so it floats with sky around it, but without their slow turn, which redraws the shadows every frame. Several matches in a row on one island keep its world; above 4× the view waits up to 2.5 s for another match on the island on show before cutting to a new one, and changes island with a scene change only at the speeds where a match is followed move by move. A watched match does not show the aiming of spells.
- **The profile file**: one JSON document (`kind: "atomz-evo-ai"`, format 1) with the weights, the optimiser's moments and every step's weights in little-endian base64, checked field by field on import (sizes against the network shape, finite numbers, ids of safe characters, at most 40 million characters).
- **In the game** (`app/ais.ts`, `app/training.ts`, `app/aiSeats.ts`): the `ais` store of the IndexedDB database (version 3) keeps each AI as its file and a summary for the lab; the training pool is two Web Workers fewer than the cores (built as ES-module workers); a seat's weights are copied into the match and into the autosave (version 2; version 1 saves still load), and its choices come from one worker of their own, paced like the bots'.

## 3. Milestones

### M1 — Playable core (greybox)

**Goal:** prove the core loop is fun before anything is polished.

Scope:

- Project scaffold, toolchain, `npm run check`, the debug interface and the screenshot script.
- Engine with the core rules of concept §3: heights and outlets, capacity, cells without outlets, placement, bursts in waves, capture, the stop when one player is left, elimination and victory.
- Map format, first version, and three test maps: flat, two levels, and one with a basin and a ridge.
- Greybox rendering: plain blocks, plain spheres for pawns with a readable count, bursts animated wave by wave from engine events.
- Camera with rotation and tilt, cell picking, mouse and touch.
- Hot-seat play for 2 to 6 humans with a minimal HUD: whose turn it is, who is still in, restart.

Done when:

- Unit and property tests cover the rules: a move never creates or destroys pawns (except the pawns an endless chain loses when it is cut, concept §3.4), the same seed and moves always give the same result, every chain reaction ends.
- A scripted match is played to victory through the real interface in the end-to-end test.
- The engine benchmark meets its budget.

User review: play a few matches with someone, on all three maps.

Questions expected: confirmation of the rule assumptions in the concept (capacity equals outlets, no passing, the early stop of a chain, no elimination before the first turn) and of the wave rule for cells that hold more pawns than they can send.

### M2 — Complete game: spells, maps, bots

**Goal:** every rule of the concept works, and the open balance questions get answered with data.

Scope:

- Burst threshold as a match parameter: a cell bursts at its number of outlets plus one, or at its number of outlets (concept, open questions). The balance lab compares the two.
- Spells: seeded spawning with a tunable frequency, the four spells, the targeting step, and every consequence of Pulverize (lost capacity, immediate bursts, a map split in pieces).
- Scenery cells that block play, and the turn timer.
- Final map format (heights, scenery type per cell, name, supported player counts) and **six curated islands**, each designed around a different idea: plateau fortress, terraces, basin, ridge, archipelago, and one that is fragile to Pulverize.
- Random island generator, seeded, with guarantees: one connected piece, enough playable cells for the chosen number of players, real height variety.
- Match setup: seats (human or bot), map or random island, timer.
- Reference bots, random and greedy. They are permanent: opponents from M2 on, and from M6 also the benchmarks for the AI.
- Balance lab: `npm run sim` plays thousands of bot matches and reports match length, win rate by seat, and the share of matches that do not resolve, for each map, spell frequency and burst threshold.

Done when:

- Each spell and each edge case has tests; the generator passes its guarantees on 1,000 seeds.
- The balance lab report exists and backs a recommendation for each open question.
- A match against bots can be played from setup to victory on every curated island.

User review: play against the bots on several islands and on random ones.

Questions expected, each with the balance data behind the recommendation: default spell frequency, whether the first player needs a counterweight, Skip in two-player matches, whether spells stay until activated, which burst threshold (or both as a match option), and whether long matches on maps with closed areas need a remedy.

**After this review the rules are frozen.** Any later rule change is reported as important.

### M3 — The diorama

**Goal:** the world looks like the style reference.

Scope:

- Palette and lighting fixed as shared design tokens.
- Island builder: bevelled blocks, grass tops, terracotta cliffs, sand-stone paths, a tapering rocky underside, all with the hand-painted look.
- Procedural scenery kit: conifers, cube bushes, ruined arches and towers, water channels with waterfalls pouring off the edge.
- Sky: pale teal gradient, haze, a sea of clouds below, distant islets, birds.
- Soft key light, sky fill, gentle shadows; quiet ambient motion in water, clouds, birds and trees.
- Final camera: inertia, limits, zoom, automatic framing, reset.
- Playable and blocked cells told apart at a glance; hover and selection shown on the terrain.
- The six curated islands dressed by hand; random islands dressed by the generator.
- Quality tiers for tablets.

Pawns stay as placeholders, but must remain readable.

Done when:

- Screenshots of every curated island from four angles, and of ten random islands, have been reviewed by Opus against the reference and hold up.
- The frame budget is met on every curated island.
- Visual regression snapshots exist for the curated islands.

User review: look at every island, rotate and tilt, on desktop and on a tablet. Expect the most back-and-forth here and in M4.

Questions expected: only if a part of the reference style cannot be matched and a visual alternative has to be chosen.

### M4 — Energy and chain reactions

**Goal:** the chain reaction is the show.

Scope:

- Final orbs: glowing, in the player's colour, arranged so the count reads at a glance, with a numeric label for large stacks on cells without outlets.
- Instability: a cell close to bursting visibly trembles and pulses.
- Choreography: placement, bursts in waves with a rising tempo, orbs arcing to their targets and falling to lower levels, the colour flip of captured cells.
- Spells: a marker for each spell on the map, target selection, and the effect of Skip, Remove, Convert and Pulverize, including the block crumbling away.
- Elimination and victory moments.
- Six player colours that stay distinguishable against the palette and for colour-blind players, each with a second, non-colour cue.
- Animation speed setting, fast-forward for long chains, and a reduced-motion option.
- Sound effects for placement, bursts, captures, spells, elimination, victory and interface actions, with volume and mute.

Done when:

- Frame sequences of a small burst, a long chain, each spell and a victory have been reviewed by Opus.
- A chain of more than fifty bursts holds 60 fps on desktop.
- A test confirms that what is shown after any animation matches the engine state exactly.

User review: trigger big chains, use every spell, listen with sound on.

Questions expected: none planned.

### M5 — Interface and game flow

**Goal:** a complete, clean, modern game from the first screen to the last.

Scope:

- Design system: type scale, colour and spacing tokens, and the components (button, panel, dialog, slider, toggle, seat card, toast).
- Screens: title, match setup, map browser with live 3D previews, in-game HUD (turn order, player status, timer, spell information, pause), how to play, victory and match summary, settings.
- Points mode (concept §3.6, added after M4): the mode and the points target in the engine, with tests; the choice of mode in match setup; each player's points against the target in the HUD; a victory on points, told apart from a victory by elimination. The balance lab runs the points mode too.
- Captured pawns (concept §3.7): the per-player count, kept turn by turn for the whole match in both modes, and shown as charts in the match summary: captured pawns over the turns, one line per player in their colour and symbol. Charts are drawn in code like the rest of the interface (SVG), with no charting library.
- How to play as a short interactive lesson on a tiny map.
- A clear hand-over cue between human turns.
- Autosave and resume of the match in progress.
- Layouts for desktop and for tablets in both orientations; full keyboard navigation and visible focus.
- Transitions between screens, with the camera moving between menu and match.

Bots still fill the AI seats.

Done when:

- End-to-end tests cover every flow at a desktop and a tablet viewport.
- Screenshot sets of every screen, in both layouts, have been reviewed by Opus.
- Automated accessibility checks pass on every screen.
- A points-mode match is played from setup to a victory on points through the real interface, and the match summary's charts match the counts the engine reports.
- The balance lab report covers the points mode on every curated island and on random ones.

User review: go through the whole game as a new player would, on desktop and tablet, and play a match in the points mode.

Questions expected: none planned.

### M6 — Learning AI

**Goal:** an AI you can create, watch learn, and lose to.

Scope:

- Network, backpropagation and optimiser, with gradient tests.
- Board encoding, TD(λ) self-play trainer, turn-limit draws, training on curated and random islands with varying player counts, in both modes. In the points mode the encoding includes the mode and each player's points as a share of the target.
- Worker pool and the headless `npm run train` command, which also continues a player's exported AI on another machine (user decision at planning).
- The built-in AI (user decision at planning): one AI trained headless for long, shipped with the game as five preset levels of difficulty.
- AI profiles: create, name, delete, export, import, with training history and five steps of strength kept along the way, spread over its whole growth (user decision at planning).
- Training screen, the centre of the milestone (user decision at planning): the AI is watched playing itself and learning, at any speed from 0.5× up to the maximum the machine allows; start and pause, strength curve, matches played, time trained.
- AI seats in match setup: the built-in AI's five levels and the player's AIs with the step to play, beside the reference bots, each with an indication of strength; several different AIs in one match; AI turns paced so a human can follow them.

Done when:

- In a headless run of at most ten minutes on the development machine, a new AI reaches a 95% win rate against the random bot and 60% against the greedy bot in two-player matches on the curated islands.
- The strength curve of that run rises steadily.
- The interface holds 60 fps while training runs.
- AIs survive a reload and an export/import round trip.

If the learning targets are not met, Opus works down this list before reporting: better cell inputs, tuned hyperparameters, a larger network, and finally a two-move lookahead on top of the learned evaluation.

User review: create an AI, watch it train at several speeds, play it at several of its steps, and play the five built-in levels.

Questions expected: none were planned; the detailed planning raised three, answered under [Product questions](#product-questions) below.

#### How "done" is measured

Fixed before the work starts, so that the result cannot be read either way.

- **The accept run** is `npm run train -- --accept`: a new AI from the reference seed, with the game's own default curriculum and settings (nothing is tuned for the test alone), trained for a fixed number of matches chosen so that training takes at most seven minutes on the development machine. The whole command, final evaluation included, ends within nine minutes (a reviewer's tool call stops at ten) and prints the time it used. The final evaluation is 600 two-player matches against each reference bot under the game's rules in the classic mode: the six curated islands × both seats × 50 fixed seeds; a match that reaches the turn limit counts as not won. The command fails unless the AI wins at least 95% against random and 60% against greedy.
- **Not a lucky seed**: the accept run passes on the reference seed and on two other seeds.
- **Rises steadily**: the run has at least ten checkpoints at fixed match counts, each with 120 evaluation matches (60 per bot); the score is the mean of the two win rates. Averaged over three consecutive checkpoints it never falls by more than five points, and the rank correlation between checkpoint order and score is at least 0.8. The command checks both.
- **60 fps while training**: `npm run perf -- --training` opens the training screen on the machine's GPU at the high tier, trains on every worker while the AI is watched, once at normal speed and once at the maximum, and applies the limits of the chain measurement (median frame at 60 fps, at most 5% of frames over 25 ms).
- **Survive**: an end-to-end test creates an AI, trains it briefly, reloads, exports it, deletes it, imports the file and finds the same name, history and choices on a fixed position.
- **One format in both places**: a test carries an AI from the game through the headless command and back, and a file made by the headless command alone is imported and trained further in the game.
- **The five levels are levels**: in the training report every built-in level beats the one below it in at least 60% of 200 two-player matches on the curated islands, level 5 beats the greedy bot by the widest margin the long run reached (at least the 60% of the accept run), and level 1 loses most matches to the greedy bot.
- **One AI plays everything** is measured, not assumed: the training report also gives the accepted AI's results with three, four and six players, on random islands and in the points mode, against the bots. These are reported, not gates.

#### Measured at planning

- A curated island has 46–60 cells and 108–156 links. A two-player greedy match lasts 160–250 turns with 24–30 legal choices per decision. Greedy beats random in 97–100% of matches on every island.
- The engine simulates 3–5 million choices per second from a mid-game position, so **the network is the whole cost** of an AI move. One evaluation of a 52-cell island in plain JavaScript takes about 20 µs with 8 units per cell and 2 rounds of messages, 45 µs with 8 and 3, 120 µs with 16 and 3, 290 µs with 24 and 4. Seven minutes on the development machine (ten cores, four of them fast) then buy roughly 19,000, 9,000, 3,400 or 1,400 self-play matches on full-size islands.
- What follows from it: the network stays small and its size is the main trade-off of M6.5; the cost of a match grows roughly with the cube of the number of cells (evaluation, choices and length each grow with it), so small islands in the curriculum buy many more matches; evaluations per second get a budget in `npm run bench`, like the engine.

#### Design fixed at planning

- **Pure core, thin adapters.** `ai/` holds the network, the encoding, the AI player, self-play, the trainer and its coordinator, the evaluation and the profile format, with no clock, DOM or storage (the architecture test already holds `ai/` to it). The worker pools, the time and the storage are adapters: `tools/train.ts` with Node worker threads, `app/training.ts` with Web Workers. Both run the same coordinator.
- **The value** is the chance that one player wins, read from a position after a choice has been fully resolved. A won position is rated exactly, without the network. A choice that leaves a spell waiting for its target is rated like any other position, with the waiting spell among the inputs.
- **The AI sees nothing a player could not.** Simulating a choice also draws the spell that appears at the end of that turn; the encoding leaves out a spell that appeared on the turn being simulated. (The greedy bot does see it; it stays as it is, since the balance data rests on it.)
- **The AI has no dice.** Equal ratings are broken by a hash of the match seed and the turn, so its choice is a function of the position and its weights; a replay never has to consult it.
- **Learning**: at every position of a self-play match the value of every player still in is moved towards its λ-return; the match ends at 1 for the winner and 0 for the others, and the worth of a draw at the turn limit is a setting. Self-play explores with a seeded generator; evaluation matches and matches against people always play the best-rated choice.
- **Parallel and reproducible.** Training advances in rounds of a fixed number of matches, their seeds derived from the AI's seed and the round. The workers play a round with the same copy of the weights and return each match's gradient and statistics; the coordinator adds them in match order and takes one optimiser step. The result therefore depends on the seed and the number of matches only, never on the number of cores or on timing (bit for bit on one JavaScript engine; another engine may round `exp` differently, which changes the digits, not the learning). No shared memory: `SharedArrayBuffer` needs cross-origin isolation headers that a static host such as GitHub Pages does not send. Checkpoints fall at fixed match counts; the time trained is kept beside them by the adapter.
- **Curriculum**: one default mix for every AI, in the game and headless: small regular islands (cheap, and the shared weights carry over to larger ones), the curated islands and random islands; two to six players, weighted towards two; both modes. Its weights are tuned in M6.5.
- **Strength**: evaluation matches are two-player matches on the curated islands on fixed seeds, against the reference bots and against the AI's own last step. They give the win rates and one rating on a scale anchored on the bots (random at 0, greedy at a fixed value), which keeps rising after the win rate against greedy has saturated. The rating is the strength curve and the indication of strength in match setup.
- **An AI in a match** plays with the weights of the step or level chosen for its seat, copied into the match and its autosave when it starts, so training it meanwhile or deleting it does not change or break the match. Its choices are computed in a worker (a regular island can have 196 cells: tens of milliseconds a move) and paced like the bots'.
- **Watching is the centre of the training screen** (user decision). The island shows the AI playing itself: the training match that finished last, replayed from its map, seed and choices through the same controller and events as any match, so what is watched is a real training match, exploration included, and the main thread never rates a position. The speed is free, from 0.5× up to the maximum: a continuous control that first speeds the animation up and at its end drops it, applying as many choices per frame as fit a time budget. Training itself always runs at full speed on the workers, whatever the watching speed. A match on a new island comes in through a scene change; at high speeds the view stays on one island for several matches so the world is not rebuilt at every match. The signs of learning are on screen with the match: the curve growing, the counters, and the moment a new step of strength is reached.
- **A profile** is an id, a name, the format version (encoding and network shape), the weights, the optimiser's state, the round reached, the history (per checkpoint: matches, time, win rates, rating), the steps kept and the totals. The file is one JSON document with the numbers in base64, checked field by field on import with size limits. There is one format: the game and the headless command read and write the same file with the same code.
- **Steps of strength** (user decision: five steps spread over the AI's growth; Opus had first been asked for the last five and objected that after a long training they would all be strong and alike). At every checkpoint the AI plays 100 two-player matches on the curated islands against its last step, both seats, fixed seeds; when it wins at least 60% of them it is clearly stronger, and its weights become a new step, numbered by its place in the chain. An AI keeps five of them: always the latest; as the lowest, the first step that wins three matches in four against the random bot (its untrained start until it has one); and three between, as evenly spread by their place in the chain as the steps still kept allow. When a sixth arrives, the one between the lowest and the latest whose loss leaves the most even spread is dropped. So one AI offers easy to hard, each step beats the ones below it, a seat names an AI and one of its steps (the latest by default), and weights still short of a new step are not offered. One function in `ai/profile.ts` holds the rule, for the game and for the headless command, which can also keep every step (`--steps all`).
- **The built-in AI** (user decision) is an ordinary profile: trained by the headless command for as long as it keeps gaining (on the development machine or on the server, through a pipeline job started by hand, `.gitea/workflows/train.yml`, which runs the command for the hours asked and keeps the file as an artifact), with every step kept. `npm run train -- --levels` then picks five of its steps by the same rule as any AI's, applied to the whole chain at once, so the spread is exactly even. The result is committed as `src/ai/builtin.json` and loaded by the game as five preset opponents; anyone can import that file and train it further. It is the one data file the game ships that code does not generate at run time (`CLAUDE.md` names the exception); a longer run on the server replaces it without any change to the code.
- **Training elsewhere** (user decision): the profile file is the whole state of a training, so `npm run train -- --in <file> --out <file>` goes on from where the file stopped, for a number of matches or minutes, on any machine with Node and a copy of the repository: it needs no installed package and no browser, and it writes the file at every checkpoint, so a stopped run loses little. Importing the file back into the game brings the history, the steps and the time trained in both places; trained there further, it can be exported again. The game itself still makes no network call: the file is carried by hand.

Training in the game runs on the training screen, the mode made for watching it, and pauses on leaving it; unattended training is the headless command's job.

#### Work breakdown

Rules for the whole milestone: the engine and the rules are not touched; one commit at least per task, with `npm run check` passing; never two heavy jobs at once (training runs, browser tests, reviewers), since several of the numbers are times. The order goes by risk: nothing of the interface is started before gate G2.

**Phase A — the learning core, headless**

| Task | What is built | Exit |
| ---- | ------------- | ---- |
| M6.1 Network | `ai/net.ts`: message-passing layers over outlets and inlets with separate weights, pooled readout, backpropagation, Adam; `Float32Array` in use, `Float64Array` in tests. | Gradients match numeric differences on random boards, cells without links and pulverized cells included. `npm run bench` reports evaluations per second on Citadel against a budget. |
| M6.2 Encoding and AI player | `ai/encode.ts`, `ai/player.ts`: cell and global inputs relative to one player (the mode and points shares included), the choice by best-rated position, the hidden new spell, the tie-break by hash. | Property tests: the value is unchanged when players are relabelled, when the island is mirrored or turned, and by a spell spawned on the simulated turn; a pulverized cell has no influence. An untrained AI plays whole legal matches on curated, random and regular islands, 2–6 players, both modes. |
| M6.3 Self-play and TD(λ) | `ai/selfplay.ts`, `ai/trainer.ts`, `ai/evaluate.ts`: a match to a gradient, exploration, the curriculum sampler, the turn-limit draw, the single-thread trainer, evaluation matches and the rating. | **Gate G1, it learns**: on one thread, in at most two minutes on small islands, 90% against random with two players. A version of it lasting seconds is a unit test. The same seed gives the same weights bit for bit. |
| M6.4 Profile and parallel training | `ai/profile.ts` (model, steps and the rule that keeps them, file format, validation), `ai/coordinator.ts`, `tools/train.ts`, `tools/train-worker.ts`: rounds, seeds, merge order, checkpoints; `npm run train` with its options (a new AI or `--in` a profile file, `--out`, matches or minutes, `--steps all`), the file written at every checkpoint, the accept mode and its checks; the curve written to `docs/ai-training-data.md`. Only Node is needed: no installed package. | One worker and all workers give identical weights. A run stopped and continued from its file ends with the same weights as one run. File round-trip property test; broken and hostile files are refused (sizes, non-numbers, unknown version). Matches per minute are reported. |
| M6.5 Reaching the targets | Experiments under one protocol: every change is judged by the accept run on three seeds. Order: cell inputs, hyperparameters (λ, learning rate, exploration, round size, worth of a draw), curriculum mix, network size, then the two-move lookahead. What was tried and its numbers go into `docs/ai-training-report.md`. | **Gate G2, the targets**: the accept run passes on three seeds. The encoding and the network shape are frozen as format 1. If the list is exhausted first, the work goes on with the best AI and the miss is reported at the handoff. |
| M6.6 The built-in AI | The pipeline job that trains on demand; the long run with every step kept, stopped when the rating has stopped rising; `--levels`, which picks the five and measures them against each other and the bots; `src/ai/builtin.json` and its loader. It runs in the background of phase B, never beside a timed measurement, and can be repeated later for a stronger file. | **Gate G3, five levels**: each level beats the one below as "How done is measured" says; the numbers are in the training report. |

**Phase B — the AI in the app, driven by the debug interface, no new screens**

| Task | What is built | Exit |
| ---- | ------------- | ---- |
| M6.7 Storage | `app/ais.ts`: the `ais` store (database version 3), create, rename, delete, export as a download, import from a file (an AI already here is replaced or kept beside the new one), a request for persistent storage. | The upgrade keeps the settings and the saved match. A file made by the headless command is imported, and an exported one is read by the command. |
| M6.8 Training service | `app/training.ts`, `app/train-worker.ts`: the pool of Web Workers on the same coordinator; start, pause, resume (a new AI or an imported one); the profile saved at every checkpoint and on pause; counters, curve points, new steps and finished matches published to a store; debug hooks with a tiny configuration for tests. | In the test browser: matches are counted, a curve point appears, pause, reload, resume goes on from the saved round. The build has the worker as a chunk of its own and makes no network call. |
| M6.9 Watching | The controller's watching mode: the stream of finished matches replayed on the island, the free speed from 0.5× to the maximum with its per-frame budget, the scene change between islands and the rule that holds an island at high speeds, sound following the speed (silent at the top). Built and tuned before any panel exists, because it is what the screen is for. | Browser tests: what the board shows matches the engine after a watched match at 1×, at a high speed and at the maximum. On the GPU the frame-rate limits hold at 1× and at the maximum while every worker trains. Frame sequences at three speeds looked at by Opus. |
| M6.10 AI seats | The seat model: a built-in level, or an AI's id and step; weights copied at the start; choices from a worker through an asynchronous seat player in the controller; several AIs and all-AI matches; autosave version 2 with the copies; old saves still load. | Controller unit tests with AI seats. Browser tests: human against AI plays moves, resumes after a reload, AI against AI reaches the end. |

**Phase C — the interface**

| Task | What is built | Exit |
| ---- | ------------- | ---- |
| M6.11 Training screen | Built first and given the most care. The island with the AI playing itself fills the view; a light panel holds start and pause, the speed control, the strength curve in the report's chart language (SVG), matches played, time trained, win rates against the two bots, the steps reached; a new step is marked as it happens. | For the three tasks together: all text in the strings module; keyboard, focus and 44 px targets; desktop and tablet layouts in both orientations; the accessibility check covers the new screens and dialogs; `npm run shots` gains the training screen (idle, training at 1× and at the maximum as frame sequences, a long curve, a new step), the lab and the setup with AI seats; Opus has looked at them beside the style reference. |
| M6.12 AI lab | A screen listing the player's AIs (name, strength, matches, time trained, steps) with create and name, rename, delete with confirmation, export, import (replace or keep both when the AI is already here), and the way into training; its entry on the title screen. | |
| M6.13 Match setup | A seat is a human, a reference bot, a built-in level (1 to 5) or one of the player's AIs with its step (the latest unless changed), each with its strength shown. | |

**Phase D — proof and handoff**

| Task | What is done | Exit |
| ---- | ------------ | ---- |
| M6.14 Tests and frame rate | End-to-end flows at both viewports (create, train briefly while watching, change speed, pause, reload, export, delete, import, train further, seat with a step, play; a match against a built-in level); the test that carries an AI from the game through the headless command and back; `npm run perf -- --training` at 1× and at the maximum. | The pipeline is green; the frame-rate limits hold. |
| M6.15 Documents | Concept §6, the AI decisions in section 2 of this plan, the status table, the training report with the accept numbers, the five levels and the wider measurements; how to train on a server, in the report. | Documents match what was built. |
| M6.16 Reviews and handoff | `visual-critic` (told that the training screen is the centre), then `milestone-verifier`, each at most twice and never together; nothing else heavy runs during the verifier's accept run. | PASS and READY, or what is left goes into the handoff. |

#### Product questions

Asked and answered at planning (28 November 2026), because each changes what is built:

1. **Who a new player plays against before training anything**: the reference bots stay; and the game ships a built-in AI, trained headless for long, as five preset levels of difficulty.
2. **Earlier strengths of an AI**: a player's AI keeps five steps spread over its whole growth, from its first sensible level to its latest, to be used in matches like the built-in levels. The user first asked for the last five and chose the spread after Opus's objection; the criterion for a step was left to Opus (it clearly beats the step before).
3. **When training runs**: in the game, in a mode of its own where the AI is watched playing itself at a free speed up to the maximum, which is central to the game for the user; or headless without any interface, for example on a server. The AIs of the two are the same thing in one format: import, train further and export work in both directions.

Left for the review, with the thing itself to look at, and answered there: strength is shown as the rating number; the levels are named Level 1 to Level 5; the two reference bots stay in match setup.

### M7 — Polish and release

**Goal:** a release candidate.

Scope:

- Performance pass on the tablet tiers; loading and first-run experience.
- Richer decoration on random islands (M3 review): more ruins on the rim outcrops, cliff details and paths, all decorative only, so the playable map and the balance data stay as they are.
- Installable, offline-capable PWA; app icon and share image rendered from the game.
- Cross-browser pass in Chromium, WebKit and Firefox.
- Resilience: lost graphics context, full storage, corrupted saves.
- Final balance pass, running trained AIs through the balance lab.
- Final accessibility pass, bundle size check, long automated soak matches.
- README: how to run, build and host.

Done when: the full check passes in all three browser engines, a soak run of 1,000 automated matches completes without error, and no known defect is open.

User review: the release candidate, on the devices the user cares about.

## 4. Where the open questions of the concept get answered

| Open question (concept)     | Answered at | Answer                                                     |
| --------------------------- | ----------- | ---------------------------------------------------------- |
| Rule assumptions            | M1 review   | Confirmed                                                  |
| Burst threshold             | M2 review   | Above the outlets only; the variant is rejected            |
| Long matches, closed areas  | M2 review   | Spells vanish after 3 rounds and come faster every 60 turns |
| Spell frequency             | M2 review   | Every 8 turns on average by default                        |
| First-player advantage      | M2 review   | No counterweight                                           |
| Skip with two players       | M2 review   | Kept                                                       |
| Spells stay until activated | M2 review   | No: they vanish after 3 rounds                             |
| Points mode (new, after M4) | User, after M4 | A point is an enemy pawn captured; target is the island's capacity; built in M5 |
| Opponents before any training (new, M6) | M6 planning | The reference bots stay; a built-in AI gives five preset levels |
| Earlier strengths of an AI (new, M6) | M6 planning | Five steps spread over its growth, chosen in match setup |
| Where training runs (new, M6) | M6 planning | The training screen, where watching is central, or headless elsewhere; one format both ways |
| How strength is shown (new, M6) | M6 review | A rating: random bot 0, greedy bot 700                 |
| Names of the five levels (new, M6) | M6 review | Level 1 to Level 5                                  |
| Reference bots in match setup (new, M6) | M6 review | They stay beside the five levels               |
| Final balance check         | M7          | Trained AIs in the balance lab                             |

## 5. Risks

- **The AI does not learn well enough.** It is the main technical risk and, by the chosen order, it comes late. It is contained by building what the AI needs early: a pure, fast, deterministic engine and reference bots in M1–M2, and a fallback list in M6.
- **Visual quality is judged by a model.** The `visual-critic` sub-agent judges screenshots without having built what they show, which removes the author's bias and catches defects, but it is still a weaker judge of taste than the user. M3 and M4 are where review rounds are most likely.
- **Independent review is expensive.** In M1 the two reviewers ran five rounds each, most of them refining a greybox. Since then the critic starts at M3, each reviewer is capped at two runs per milestone, and both work from contact sheets and batched reads.
- **Matches that do not resolve.** With the rules as written, the balance lab finds many bot matches that never end: islands with several summits let players settle out of reach, and spells that stay until claimed pile up on cells nobody wants and stop new ones from appearing. One summit per island and spells that expire and speed up remove it in the lab; the user adopted the second at the M2 review.
- **No real tablet in the loop.** Frame budgets and viewport tests stand in; the user's own tablet check at the M3, M4 and M5 reviews is the real test.
- **Rule changes after M2.** They ripple into animation, the tutorial and trained AIs. This is why the rules are frozen at the M2 review. The points mode, added after M4, is the one exception so far: it leaves the classic rules untouched and comes before the tutorial (M5) and the AI (M6), so nothing already built has to be redone. Its target was set from greedy-bot matches, which do not play for points; real players racing for the target may reach it sooner, and the final balance pass in M7 checks it with trained AIs.
