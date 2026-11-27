/**
 * Player symbols: the second cue, besides colour, that tells the players apart.
 * The board paints them on owned cells (as signed distance functions in the
 * overlay shader) and the interface draws them as SVG; both come from here so
 * they stay the same shapes.
 */

export const PLAYER_SYMBOLS = ['circle', 'square', 'triangle', 'diamond', 'cross', 'star'] as const;
export type PlayerSymbol = (typeof PLAYER_SYMBOLS)[number];

/** Five-point star in a 24-unit box, centred at (12, 12.6) so it sits optically centred. */
function starPath(): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 9.6 : 4.1;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)} ${(12.9 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

/** SVG path of each symbol in a 24 × 24 box. */
export const SYMBOL_PATHS: Readonly<Record<PlayerSymbol, string>> = {
  circle: 'M12 3.5a8.5 8.5 0 1 1 0 17a8.5 8.5 0 1 1 0-17Z',
  square: 'M4.5 4.5h15v15h-15Z',
  triangle: 'M12 2.8L21.6 19.6H2.4Z',
  diamond: 'M12 1.8L22.2 12L12 22.2L1.8 12Z',
  cross: 'M8.8 3h6.4v5.8H21v6.4h-5.8V21H8.8v-5.8H3V8.8h5.8Z',
  star: starPath(),
};

/**
 * GLSL: signed distance to symbol `id` (index in PLAYER_SYMBOLS) of radius about
 * 1, at point `p` (y up). Negative inside.
 */
export const SYMBOL_SDF_GLSL = /* glsl */ `
float sdBox2(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float sdTriangle(vec2 p, float r) {
  const float k = 1.7320508;
  p.x = abs(p.x) - r;
  p.y = p.y + r / k;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
  p.x -= clamp(p.x, -2.0 * r, 0.0);
  return -length(p) * sign(p.y);
}
float sdCross(vec2 p, vec2 b) {
  p = abs(p);
  p = (p.y > p.x) ? p.yx : p.xy;
  vec2 q = p - b;
  float k = max(q.y, q.x);
  vec2 w = (k > 0.0) ? q : vec2(b.y - p.x, -k);
  return sign(k) * length(max(w, 0.0));
}
float sdStar5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float symbolSdf(vec2 p, float id) {
  if (id < 0.5) return length(p) - 0.82;
  if (id < 1.5) return sdBox2(p, vec2(0.72));
  if (id < 2.5) return sdTriangle(p + vec2(0.0, 0.2), 0.98);
  if (id < 3.5) return sdBox2(mat2(0.7071, -0.7071, 0.7071, 0.7071) * p, vec2(0.7));
  if (id < 4.5) return sdCross(p, vec2(0.86, 0.3));
  return sdStar5(p - vec2(0.0, -0.06), 0.98, 0.42);
}
`;
