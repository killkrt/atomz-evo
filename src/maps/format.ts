/**
 * Map format, version 1.
 *
 * A map is drawn as rows of characters, one per grid cell: a digit 0-9 is the
 * height of a cell, `.` is a grid position without a cell. Rows run along the
 * x axis; successive rows go along the z axis.
 */

import { type Board, type BoardLayout, createBoard } from '../engine/index.ts';

export interface MapDefinition {
  readonly format: 1;
  readonly id: string;
  readonly name: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly rows: readonly string[];
}

export function parseLayout(def: MapDefinition): BoardLayout {
  const depth = def.rows.length;
  if (depth === 0) throw new Error(`Map ${def.id} has no rows`);
  const width = (def.rows[0] as string).length;
  const heights: (number | null)[] = [];
  def.rows.forEach((row, z) => {
    if (row.length !== width)
      throw new Error(`Map ${def.id}: row ${z} has length ${row.length}, expected ${width}`);
    for (const ch of row) {
      if (ch === '.') heights.push(null);
      else if (ch >= '0' && ch <= '9') heights.push(Number(ch));
      else throw new Error(`Map ${def.id}: invalid character '${ch}' in row ${z}`);
    }
  });
  return { width, depth, heights };
}

export function boardFromMap(def: MapDefinition): Board {
  const board = createBoard(parseLayout(def));
  if (board.cellCount < def.maxPlayers) {
    throw new Error(`Map ${def.id} has fewer cells than its maximum player count`);
  }
  return board;
}
