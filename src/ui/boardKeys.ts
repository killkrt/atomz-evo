/**
 * Keyboard moves over the board: an arrow key goes to the nearest cell in that
 * direction on screen, whatever way the camera is turned.
 */

type Point = { x: number; y: number } | null;

/**
 * The cell to move to from `from` (-1: none yet) in screen direction (dx, dy).
 * With no cell yet, or no direction, it is the cell nearest the middle of the cells.
 */
export function nextCell(points: readonly Point[], from: number, dx: number, dy: number): number {
  const at = from >= 0 ? points[from] : null;
  if (!at || (dx === 0 && dy === 0)) {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const p of points)
      if (p) {
        sx += p.x;
        sy += p.y;
        n++;
      }
    if (n === 0) return -1;
    return nearest(points, { x: sx / n, y: sy / n });
  }
  let best = from;
  let bestScore = Infinity;
  for (let c = 0; c < points.length; c++) {
    const p = points[c];
    if (!p || c === from) continue;
    const vx = p.x - at.x;
    const vy = p.y - at.y;
    const along = vx * dx + vy * dy;
    if (along <= 4) continue;
    const across = Math.abs(vx * dy - vy * dx);
    // Straight ahead first; a cell off to the side costs more than one further on.
    if (across > along * 1.6) continue;
    const score = along + across * 2;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function nearest(points: readonly Point[], to: { x: number; y: number }): number {
  let best = -1;
  let d = Infinity;
  for (let c = 0; c < points.length; c++) {
    const p = points[c];
    if (!p) continue;
    const e = (p.x - to.x) ** 2 + (p.y - to.y) ** 2;
    if (e < d) {
      d = e;
      best = c;
    }
  }
  return best;
}
