import { describe, expect, it } from 'vitest';
import { cellAt } from './board.ts';
import type { MatchEvent } from './events.ts';
import {
  applyMove,
  applyTimeout,
  cloneMatch,
  createMatch,
  createPosition,
  isLegal,
  legalMoves,
  type MatchState,
  meanSpellGap,
  NEVER_BURSTS,
  pendingSpell,
} from './match.ts';
import { coreRules, defaultRules, type MatchRules, NO_SPELL, SPELLS } from './rules.ts';
import { board, playRandom, totalPawns } from './test-helpers.ts';

const at: MatchRules = { ...coreRules, threshold: 'at' };

function play(s: MatchState, cell: number): MatchEvent[] {
  const events: MatchEvent[] = [];
  applyMove(s, cell, events);
  return events;
}

function moves(s: MatchState): number[] {
  const out = new Int32Array(s.board.cellCount);
  return Array.from(out.subarray(0, legalMoves(s, out)));
}

describe('burst threshold "at"', () => {
  it('bursts as soon as the pawns equal the outlets, and the cell empties', () => {
    const b = board('111', '111', '111');
    const s = createPosition(b, {
      playerCount: 2,
      rules: at,
      cells: [
        { cell: 4, owner: 0, count: 3 },
        { cell: 0, owner: 1, count: 1 },
      ],
    });
    expect(s.limit[4]).toBe(3);
    const events = play(s, 4);
    expect(s.count[4]).toBe(0);
    expect(s.owner[4]).toBe(-1);
    expect(events).toContainEqual({
      type: 'burst',
      wave: 1,
      cell: 4,
      player: 0,
      targets: [1, 5, 7, 3],
      remaining: 0,
    });
    // The emptied cell is free for anyone.
    expect(isLegal(s, 4)).toBe(true);
  });

  it('makes a cell with a single outlet burst as soon as a pawn lands on it', () => {
    const b = board('21');
    const s = createMatch(b, 2, 1, at);
    expect(s.limit[0]).toBe(0);
    play(s, 0);
    expect(s.count[0]).toBe(0);
    expect(s.owner[1]).toBe(0);
    expect(s.count[1]).toBe(1);
  });

  it('still never bursts a cell without outlets', () => {
    const b = board('1.1');
    const s = createMatch(b, 2, 1, at);
    expect(s.limit[0]).toBe(NEVER_BURSTS);
    for (let i = 0; i < 10; i++) play(s, s.current === 0 ? 0 : 1);
    expect(s.count[0]).toBe(5);
  });

  it('cuts an endless chain one pawn below the outlets, emptying single-outlet cells', () => {
    // A closed basin floor of three cells in a row: the ends have one outlet, the middle two.
    const b = board('22222', '21112', '22222');
    const l = cellAt(b, 1, 1);
    const m = cellAt(b, 2, 1);
    const r = cellAt(b, 3, 1);
    const s = createPosition(b, {
      playerCount: 2,
      rules: at,
      cells: [
        { cell: m, owner: 0, count: 1 },
        { cell: 0, owner: 1, count: 1 },
        { cell: 4, owner: 0, count: 1 },
      ],
    });
    const before = totalPawns(s);
    const events = play(s, m);
    const cut = events.find((e) => e.type === 'chainCut');
    expect(cut).toBeDefined();
    for (const c of [l, m, r])
      expect(s.count[c] as number).toBeLessThanOrEqual(s.limit[c] as number);
    const removed = cut?.type === 'chainCut' ? cut.cells.reduce((n, c) => n + c.removed, 0) : 0;
    expect(totalPawns(s)).toBe(before + 1 - removed);
  });
});

describe('spells appear', () => {
  it('at seeded, irregular intervals, on empty or occupied cells, at most maxSpells at once', () => {
    const b = board('1111', '1111', '1111', '1111');
    const rules: MatchRules = { ...defaultRules, spellInterval: 4, maxSpells: 2 };
    const spawnTurns: number[] = [];
    let onOccupied = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = createMatch(b, 2, seed, rules);
      playRandom(
        s,
        60,
        (_c, events) => {
          for (const e of events ?? []) {
            if (e.type !== 'spellSpawned') continue;
            spawnTurns.push(s.turn);
            if ((s.owner[e.cell] as number) >= 0) onOccupied++;
          }
          expect(s.spellsOnMap).toBeLessThanOrEqual(2);
        },
        true,
      );
    }
    expect(spawnTurns.length).toBeGreaterThan(50);
    expect(onOccupied).toBeGreaterThan(0);
    // The same seed gives the same spells.
    const a = createMatch(b, 2, 5, rules);
    const c = createMatch(b, 2, 5, rules);
    const ma = playRandom(a, 40);
    for (const m of ma) applyMove(c, m, null);
    expect(Array.from(c.spell)).toEqual(Array.from(a.spell));
  });

  it('draws each gap between half and one and a half times the interval', () => {
    const b = board('111111', '111111');
    const rules: MatchRules = { ...defaultRules, spellInterval: 6, maxSpells: 99 };
    for (let seed = 1; seed <= 20; seed++) {
      const s = createMatch(b, 2, seed, rules);
      expect(s.spellCountdown).toBeGreaterThanOrEqual(3);
      expect(s.spellCountdown).toBeLessThanOrEqual(9);
      let last = 0;
      playRandom(
        s,
        40,
        (_c, events) => {
          if (!events?.some((e) => e.type === 'spellSpawned')) return;
          if (last > 0) {
            expect(s.turn - last).toBeGreaterThanOrEqual(3);
            expect(s.turn - last).toBeLessThanOrEqual(9);
          }
          last = s.turn;
        },
        true,
      );
    }
  });

  it('comes twice as often every spellRamp turns', () => {
    const rules: MatchRules = { ...defaultRules, spellInterval: 16, spellRamp: 40 };
    expect(meanSpellGap(rules, 0)).toBe(16);
    expect(meanSpellGap(rules, 40)).toBe(8);
    expect(meanSpellGap(rules, 120)).toBe(2);
    expect(meanSpellGap(rules, 1000)).toBe(1);
    expect(meanSpellGap({ ...rules, spellRamp: 0 }, 1000)).toBe(16);
    // Late in a match a spell is due on almost every turn. Cells apart: nothing bursts.
    const b = board('1.1.1.1.1.1.1.1.1.1.1');
    const s = createPosition(b, {
      playerCount: 2,
      rules: { ...rules, maxSpells: 99 },
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
      ],
      turn: 400,
    });
    let spawned = 0;
    for (let i = 0; i < 6; i++) {
      const events = play(s, s.current === 0 ? 0 : 1);
      spawned += events.filter((e) => e.type === 'spellSpawned').length;
    }
    expect(spawned).toBeGreaterThanOrEqual(3);
  });

  it('never spawns with spells off, never on a pulverized cell', () => {
    const b = board('111', '111');
    const off = createMatch(b, 2, 3, coreRules);
    playRandom(
      off,
      200,
      (_c, events) => {
        expect(events?.some((e) => e.type === 'spellSpawned')).toBe(false);
      },
      true,
    );
    const s = createPosition(b, {
      playerCount: 2,
      rules: { ...defaultRules, spellInterval: 1, maxSpells: 9 },
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 5, owner: 1, count: 1 },
      ],
      removed: [1, 2, 3, 4],
    });
    s.spellCountdown = 1;
    play(s, 0);
    expect(s.spell[1]).toBe(NO_SPELL);
    expect(s.spellsOnMap).toBe(1);
  });

  it('leaves Skip out with two players when skipWithTwo is off', () => {
    const b = board('1111', '1111', '1111');
    const rules: MatchRules = {
      ...defaultRules,
      spellInterval: 1,
      maxSpells: 99,
      skipWithTwo: false,
    };
    const kinds = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      const s = createMatch(b, 2, seed, rules);
      playRandom(
        s,
        30,
        (_c, events) => {
          for (const e of events ?? []) if (e.type === 'spellSpawned') kinds.add(e.spell);
        },
        true,
      );
    }
    expect(kinds.has('skip')).toBe(false);
    expect(kinds.size).toBe(3);
    // With three players in, Skip comes back.
    const s = createMatch(b, 3, 1, rules);
    const three = new Set<string>();
    playRandom(
      s,
      30,
      (_c, events) => {
        for (const e of events ?? []) if (e.type === 'spellSpawned') three.add(e.spell);
      },
      true,
    );
    expect(three.has('skip')).toBe(true);
  });

  it('stays until claimed by default, and expires after spellLifetime turns when set', () => {
    // Three cells apart from each other: none has an outlet, so nothing bursts.
    const b = board('1.1.1');
    const spells = [{ cell: 2, spell: 'remove' as const }];
    const cells = [
      { cell: 0, owner: 0, count: 1 },
      { cell: 1, owner: 1, count: 1 },
    ];
    const stay = createPosition(b, { playerCount: 2, spells, cells });
    stay.spellCountdown = 1000;
    for (let i = 0; i < 20; i++) play(stay, stay.current === 0 ? 0 : 1);
    expect(stay.spell[2]).toBe(SPELLS.indexOf('remove'));
    const brief = createPosition(b, {
      playerCount: 2,
      spells,
      cells,
      rules: { ...defaultRules, spellLifetime: 3 },
    });
    brief.spellCountdown = 1000;
    play(brief, 0);
    play(brief, 1);
    expect(brief.spell[2]).toBe(SPELLS.indexOf('remove'));
    const events = play(brief, 0);
    expect(events).toContainEqual({
      type: 'spellLost',
      cell: 2,
      spell: 'remove',
      reason: 'expired',
    });
    expect(brief.spell[2]).toBe(NO_SPELL);
    expect(brief.spellsOnMap).toBe(0);
  });
});

describe('claiming a spell', () => {
  it('happens only by placing a pawn on its cell, never by a burst', () => {
    const b = board('111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 2, owner: 1, count: 1 },
      ],
      spells: [{ cell: 1, spell: 'convert' }],
    });
    s.spellCountdown = 1000;
    const events = play(s, 0);
    // The burst threw a pawn onto the spell's cell: it is captured, the spell stays.
    expect(s.owner[1]).toBe(0);
    expect(events.some((e) => e.type === 'spellActivated')).toBe(false);
    expect(s.spell[1]).toBe(SPELLS.indexOf('convert'));
    // The opponent cannot place there any more; the owner can, and claims it.
    expect(isLegal(s, 1)).toBe(false);
  });

  it('opens a targeting step after the chain of the placement has resolved', () => {
    const b = board('1111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 3, owner: 1, count: 1 },
      ],
      spells: [{ cell: 0, spell: 'remove' }],
    });
    const events = play(s, 0);
    const types = events.map((e) => e.type);
    expect(types.indexOf('spellActivated')).toBeLessThan(types.indexOf('wave'));
    expect(types.at(-1)).toBe('targetRequested');
    expect(s.current).toBe(0);
    expect(s.turn).toBe(0);
    expect(pendingSpell(s)).toBe('remove');
    // The targets are every cell holding pawns, own cells included.
    expect(moves(s)).toEqual([0, 1, 3]);
    expect(() => applyMove(s, 2, null)).toThrow();
    play(s, 3);
    expect(s.winner).toBe(0);
  });

  it('skips the targeting step when the placement wins the match', () => {
    const b = board('111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
      ],
      spells: [{ cell: 0, spell: 'pulverize' }],
    });
    const events = play(s, 0);
    expect(s.winner).toBe(0);
    expect(s.pending).toBe(NO_SPELL);
    expect(events.some((e) => e.type === 'targetRequested')).toBe(false);
  });
});

describe('a spell claimed by a player who knocks themselves out', () => {
  it('after a cut chain under the at threshold', () => {
    const b = board('11.1');
    const s = createPosition(b, {
      playerCount: 3,
      rules: { ...coreRules, threshold: 'at' },
      cells: [],
      played: [],
      spells: [{ cell: 1, spell: 'remove' }],
    });
    // Player 1 places on cell 1: it bursts into cell 0, which bursts back: an endless
    // chain, cut to nothing. Player 1 is out; the Remove they claimed is lost.
    const events = play(s, 1);
    expect(events.some((e) => e.type === 'chainCut')).toBe(true);
    expect(s.eliminated[0]).toBe(1);
    expect(s.pending).toBe(NO_SPELL);
    expect(events).toContainEqual({ type: 'spellFizzled', player: 0, spell: 'remove' });
    expect(s.eliminated[s.current]).toBe(0);
  });
});

describe('Skip', () => {
  it('makes the next player in turn order lose their turn', () => {
    const b = board('111111');
    const s = createPosition(b, {
      playerCount: 3,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 3, owner: 1, count: 1 },
        { cell: 5, owner: 2, count: 1 },
      ],
      spells: [{ cell: 0, spell: 'skip' }],
    });
    const events = play(s, 0);
    expect(events).toContainEqual({ type: 'turnSkipped', player: 1, reason: 'spell' });
    expect(s.current).toBe(2);
  });

  it('gives the activator another turn with two players', () => {
    const b = board('11111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 4, owner: 1, count: 1 },
      ],
      spells: [{ cell: 0, spell: 'skip' }],
    });
    play(s, 0);
    expect(s.current).toBe(0);
    expect(s.turn).toBe(1);
  });

  it('passes over eliminated players to the next one still in', () => {
    const b = board('111111');
    const s = createPosition(b, {
      playerCount: 4,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 3, owner: 2, count: 1 },
        { cell: 5, owner: 3, count: 1 },
      ],
      spells: [{ cell: 0, spell: 'skip' }],
    });
    expect(s.eliminated[1]).toBe(1);
    play(s, 0);
    expect(s.current).toBe(3);
  });
});

describe('Remove', () => {
  it('takes one pawn off the chosen cell, own cells included', () => {
    const b = board('11111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 4, owner: 1, count: 2 },
      ],
      spells: [{ cell: 2, spell: 'remove' }],
    });
    play(s, 2);
    const events = play(s, 4);
    expect(events).toContainEqual({ type: 'pawnRemoved', cell: 4, player: 1, count: 1 });
    expect(s.count[4]).toBe(1);
    expect(s.current).toBe(1);
  });

  it('empties a cell taking its last pawn, and eliminates a player left without pawns', () => {
    const b = board('11111');
    const s = createPosition(b, {
      playerCount: 3,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 2, owner: 1, count: 1 },
        { cell: 4, owner: 2, count: 1 },
      ],
      spells: [{ cell: 0, spell: 'remove' }],
    });
    play(s, 0);
    const events = play(s, 2);
    expect(s.owner[2]).toBe(-1);
    expect(events).toContainEqual({ type: 'eliminated', player: 1, wave: 0 });
    expect(s.current).toBe(2);
  });

  it('does not eliminate a player who has not played yet', () => {
    const b = board('11111');
    const s = createPosition(b, {
      playerCount: 3,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 4, owner: 1, count: 1 },
      ],
      played: [0, 1],
      spells: [{ cell: 0, spell: 'remove' }],
    });
    play(s, 0);
    play(s, 4);
    expect(s.eliminated[1]).toBe(1);
    expect(s.eliminated[2]).toBe(0);
    expect(s.winner).toBe(-1);
    expect(s.current).toBe(2);
  });
});

describe('Convert', () => {
  it('turns every pawn on an opponent cell into the player’s own', () => {
    const b = board('1.1.1');
    const s = createPosition(b, {
      playerCount: 3,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 2 },
        { cell: 2, owner: 2, count: 1 },
      ],
      spells: [{ cell: 0, spell: 'convert' }],
    });
    play(s, 0);
    expect(moves(s)).toEqual([1, 2]);
    const events = play(s, 1);
    expect(events).toContainEqual({ type: 'converted', cell: 1, from: 1, to: 0, pawns: 2 });
    expect(s.owner[1]).toBe(0);
    expect(s.pawns[0]).toBe(4);
    expect(s.eliminated[1]).toBe(1);
  });

  it('fizzles when no opponent has a cell yet', () => {
    const b = board('1111');
    const s = createMatch(b, 2, 1, coreRules);
    s.spell[1] = SPELLS.indexOf('convert');
    s.spellsOnMap = 1;
    const events = play(s, 1);
    expect(events).toContainEqual({ type: 'spellFizzled', player: 0, spell: 'convert' });
    expect(s.current).toBe(1);
    expect(s.pending).toBe(NO_SPELL);
  });
});

describe('Pulverize', () => {
  it('removes the cell and its pawns for good', () => {
    const b = board('111', '111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 5, owner: 1, count: 1 },
        { cell: 4, owner: 1, count: 2 },
      ],
      spells: [{ cell: 0, spell: 'pulverize' }],
    });
    play(s, 0);
    // Any cell can be aimed at, empty, own or an opponent's.
    expect(moves(s)).toEqual([0, 1, 2, 3, 4, 5]);
    const events = play(s, 4);
    expect(events).toContainEqual({
      type: 'pulverized',
      cell: 4,
      owner: 1,
      pawns: 2,
      capacity: [
        { cell: 1, capacity: 2 },
        { cell: 5, capacity: 1 },
        { cell: 3, capacity: 1 },
      ],
    });
    expect(s.alive[4]).toBe(0);
    expect(s.pawns[1]).toBe(1);
    expect(isLegal(s, 4)).toBe(false);
    expect(moves(s)).not.toContain(4);
  });

  it('costs capacity only to the cells that had it as an outlet', () => {
    // Centre at height 2; left neighbour higher, right neighbour lower.
    const b = board('321');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 2, owner: 1, count: 1 },
      ],
      pending: 'pulverize',
    });
    play(s, 1);
    expect(s.capacity[0]).toBe(0);
    expect(s.capacity[2]).toBe(0);
    expect(s.limit[0]).toBe(NEVER_BURSTS);
  });

  it('makes neighbours now over capacity burst at once', () => {
    const b = board('1111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 1, owner: 0, count: 2 },
        { cell: 3, owner: 1, count: 1 },
      ],
      pending: 'pulverize',
    });
    // Cell 1 holds 2 with 2 outlets; losing cell 2 leaves it 1 outlet, so it bursts into cell 0.
    const events = play(s, 2);
    const types = events.map((e) => e.type);
    expect(types.indexOf('pulverized')).toBeLessThan(types.indexOf('wave'));
    expect(s.count[1]).toBe(1);
    expect(s.count[0]).toBe(1);
    expect(s.owner[0]).toBe(0);
    expect(s.current).toBe(1);
  });

  it('resolves bursts of several owners in turn order from the active player', () => {
    // The middle cell goes; the two full cells beside it lose an outlet and both burst.
    const b = board('11111');
    const s = createPosition(b, {
      playerCount: 3,
      current: 1,
      cells: [
        { cell: 1, owner: 0, count: 2 },
        { cell: 3, owner: 2, count: 2 },
        { cell: 0, owner: 1, count: 1 },
      ],
      pending: 'pulverize',
    });
    const events = play(s, 2);
    const wave = events.find((e) => e.type === 'wave');
    // Player 2 (index 1) is active: player 3's cell bursts before player 1's.
    expect(wave).toEqual({ type: 'wave', index: 1, cells: [3, 1] });
  });

  it('can split the map in pieces, which play on independently', () => {
    const b = board('11111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 4, owner: 1, count: 1 },
      ],
      pending: 'pulverize',
      rules: coreRules,
    });
    play(s, 2);
    expect(s.capacity[1]).toBe(1);
    expect(s.capacity[3]).toBe(1);
    // Fill both halves: bursts never cross the gap.
    for (let i = 0; i < 12; i++) play(s, s.current === 0 ? 0 : 4);
    expect(s.owner[0] === 0 || s.owner[1] === 0).toBe(true);
    expect(s.owner[3] === 1 || s.owner[4] === 1).toBe(true);
    expect(s.winner).toBe(-1);
  });

  it('destroys a spell on the cell', () => {
    const b = board('111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
      ],
      spells: [{ cell: 2, spell: 'skip' }],
      pending: 'pulverize',
    });
    const events = play(s, 2);
    expect(events).toContainEqual({
      type: 'spellLost',
      cell: 2,
      spell: 'skip',
      reason: 'destroyed',
    });
    expect(s.spellsOnMap).toBe(0);
  });

  it('ends the match when it takes the last cell of the last opponent', () => {
    const b = board('1111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 2, owner: 1, count: 2 },
      ],
      pending: 'pulverize',
    });
    const events = play(s, 2);
    expect(s.winner).toBe(0);
    expect(events.some((e) => e.type === 'wave')).toBe(false);
  });
});

describe('turns that cannot be played', () => {
  it('passes over a player who has no cell left to play on', () => {
    // Player 3 has not played; every cell left is owned by someone else.
    const b = board('1.1.1');
    const s = createPosition(b, {
      playerCount: 3,
      current: 1,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
      ],
      played: [0, 1],
      removed: [2],
    });
    const events = play(s, 1);
    expect(events).toContainEqual({ type: 'turnSkipped', player: 2, reason: 'noMove' });
    expect(s.current).toBe(0);
  });

  it('plays a random legal choice from the match generator when the timer runs out', () => {
    const b = board('1111', '1111');
    const a = createMatch(b, 2, 9, coreRules);
    const c = cloneMatch(a);
    const events: MatchEvent[] = [];
    const cell = applyTimeout(a, events);
    expect(events[0]).toEqual({ type: 'timedOut', player: 0 });
    expect(a.owner[cell]).toBe(0);
    expect(applyTimeout(c, null)).toBe(cell);
    // A pending target is drawn the same way.
    const p = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 7, owner: 1, count: 1 },
      ],
      pending: 'convert',
    });
    expect(applyTimeout(p, null)).toBe(7);
    expect(p.owner[7]).toBe(0);
  });
});
