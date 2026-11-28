/**
 * The AI's network (development plan, M6): a small message-passing network over
 * the board graph. Cells are nodes, outlets and inlets are directed links with
 * weights of their own, every cell shares the same weights, and the result is
 * pooled into one number, the logit of the chance that one player wins.
 *
 *   h0(c)  = relu(W0 x(c) + b0)
 *   hk(c)  = hk-1(c) + relu(Ak hk-1(c) + Bk out(c) + Ck in(c) + bk)     k = 1..K
 *            out(c) = ¼ Σ hk-1 over the outlets of c, in(c) = ¼ Σ over its inlets
 *   z      = [mean hK, max hK, globals]
 *   logit  = w2 · relu(R1 z + r1) + b2
 *
 * Cells that are not alive (pulverized) hold zero and take part in nothing, so
 * the same weights play any island, of any size, on any number of levels.
 *
 * Plain loops over typed arrays: the parameters are a `Float32Array` in the game
 * and a `Float64Array` in the gradient tests; activations are always doubles.
 */

export type Vec = Float32Array | Float64Array;

export interface NetShape {
  /** Inputs per cell. */
  readonly features: number;
  /** Inputs for the whole position. */
  readonly globals: number;
  /** Units per cell. */
  readonly hidden: number;
  /** Rounds of messages. */
  readonly rounds: number;
  /** Units of the readout layer. */
  readonly readout: number;
}

/** One position as the network reads it. */
export interface GraphInput {
  /** Cells, alive or not. */
  readonly n: number;
  /** Cell inputs, `n × features`, row-major. Rows of dead cells are ignored. */
  readonly x: Float64Array;
  /** 1 for a cell on the map. */
  readonly alive: Uint8Array;
  /** Outlets of cell c: `out[outStart[c] .. outStart[c + 1])`. */
  readonly outStart: Int32Array;
  readonly out: Int32Array;
  /** Inlets of cell c (the cells that have c as an outlet). */
  readonly inStart: Int32Array;
  readonly inn: Int32Array;
  /** Global inputs, `globals` long. */
  readonly g: Float64Array;
}

/** Where each block of weights sits in the flat parameter vector. */
export interface Layout {
  readonly w0: number;
  readonly b0: number;
  /** Per round: self, outlets, inlets, bias. */
  readonly rounds: readonly { a: number; b: number; c: number; bias: number }[];
  readonly r1: number;
  readonly rb: number;
  readonly w2: number;
  readonly b2: number;
  readonly size: number;
  /** Width of the pooled vector z. */
  readonly pooled: number;
}

export function layoutOf(shape: NetShape): Layout {
  const { features: F, globals: G, hidden: H, rounds: K, readout: R } = shape;
  let o = 0;
  const w0 = o;
  o += H * F;
  const b0 = o;
  o += H;
  const rounds: { a: number; b: number; c: number; bias: number }[] = [];
  for (let k = 0; k < K; k++) {
    const a = o;
    o += H * H;
    const b = o;
    o += H * H;
    const c = o;
    o += H * H;
    const bias = o;
    o += H;
    rounds.push({ a, b, c, bias });
  }
  const pooled = 2 * H + G;
  const r1 = o;
  o += R * pooled;
  const rb = o;
  o += R;
  const w2 = o;
  o += R;
  const b2 = o;
  o += 1;
  return { w0, b0, rounds, r1, rb, w2, b2, size: o, pooled };
}

export function paramCount(shape: NetShape): number {
  return layoutOf(shape).size;
}

/** Seeded generator for weight initialisation (mulberry32, like the engine's). */
function rand(state: { s: number }): number {
  state.s = (state.s + 0x6d2b79f5) >>> 0;
  let t = state.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Fresh weights: uniform within ±√(6 / fan-in) scaled down for the residual rounds; biases at zero. */
export function initParams(shape: NetShape, seed: number, out?: Vec): Vec {
  const L = layoutOf(shape);
  const p = out ?? new Float32Array(L.size);
  p.fill(0);
  const st = { s: (seed ^ 0x51ed270b) >>> 0 };
  const fill = (at: number, count: number, fanIn: number, gain: number) => {
    const a = gain * Math.sqrt(6 / fanIn);
    for (let i = 0; i < count; i++) p[at + i] = (rand(st) * 2 - 1) * a;
  };
  const { features: F, hidden: H, readout: R } = shape;
  fill(L.w0, H * F, F, 1);
  for (const r of L.rounds) {
    fill(r.a, H * H, H, 0.5);
    fill(r.b, H * H, H, 0.5);
    fill(r.c, H * H, H, 0.5);
  }
  fill(L.r1, R * L.pooled, L.pooled, 1);
  fill(L.w2, R, R, 0.5);
  return p;
}

/** The activations of one evaluation: what `backward` and the incremental pass need. */
interface Acts {
  /** Pre-activations of the input layer. */
  pre0: Float64Array;
  /** h[k], k = 0..K, each `n × H`. */
  h: Float64Array[];
  /** Pre-activations, aggregated outlets and inlets of each round. */
  pre: Float64Array[];
  ao: Float64Array[];
  ai: Float64Array[];
}

function newActs(n: number, H: number, K: number): Acts {
  const a: Acts = { pre0: new Float64Array(n * H), h: [], pre: [], ao: [], ai: [] };
  for (let k = 0; k <= K; k++) a.h.push(new Float64Array(n * H));
  for (let k = 0; k < K; k++) {
    a.pre.push(new Float64Array(n * H));
    a.ao.push(new Float64Array(n * H));
    a.ai.push(new Float64Array(n * H));
  }
  return a;
}

function copyActs(dst: Acts, src: Acts, len: number): void {
  dst.pre0.set(src.pre0.subarray(0, len));
  for (let k = 0; k < src.h.length; k++)
    (dst.h[k] as Float64Array).set((src.h[k] as Float64Array).subarray(0, len));
  for (let k = 0; k < src.pre.length; k++) {
    (dst.pre[k] as Float64Array).set((src.pre[k] as Float64Array).subarray(0, len));
    (dst.ao[k] as Float64Array).set((src.ao[k] as Float64Array).subarray(0, len));
    (dst.ai[k] as Float64Array).set((src.ai[k] as Float64Array).subarray(0, len));
  }
}

function copyRow(dst: Float64Array, src: Float64Array, base: number, H: number): void {
  for (let i = 0; i < H; i++) dst[base + i] = src[base + i] as number;
}

/**
 * A network evaluator with its own buffers, sized for the largest board it has
 * seen. Not shared between threads; one per AI player or trainer.
 *
 * Besides the full pass it has an incremental one for rating the choices of a
 * turn: `setReference` evaluates one position in full and keeps its
 * activations; `forwardDelta` then evaluates a position that differs from it in
 * a few cells by recomputing only the cells within reach of a change. Both give
 * exactly the same number, bit for bit, since every cell is computed by the same
 * operations in the same order.
 */
export class Net {
  readonly shape: NetShape;
  readonly layout: Layout;
  /** The weights; may be swapped for another vector of the same size. */
  params: Vec;

  private cap = 0;
  private main: Acts;
  private ref: Acts;
  private work: Acts;
  private readonly z: Float64Array;
  private readonly u: Float64Array;
  private readonly uPre: Float64Array;
  private readonly argmax: Int32Array;
  private aliveCount = 0;
  private last: GraphInput | null = null;
  // Reference of the incremental pass.
  private refReady = false;
  private refN = 0;
  private refOut: Int32Array | null = null;
  private refX = new Float64Array(0);
  private refAlive = new Uint8Array(0);
  private stamp = new Int32Array(0);
  private stampValue = 0;
  private lists: Int32Array[] = [];
  // Backward buffers.
  private dh = new Float64Array(0);
  private dhPrev = new Float64Array(0);
  private readonly dz: Float64Array;
  private readonly du: Float64Array;
  private readonly tmp: Float64Array;
  private readonly tmp2: Float64Array;

  constructor(shape: NetShape, params?: Vec) {
    this.shape = shape;
    this.layout = layoutOf(shape);
    this.params = params ?? initParams(shape, 1);
    if (this.params.length !== this.layout.size) throw new Error('Weights do not fit the network');
    const { hidden: H, readout: R, rounds: K } = shape;
    this.main = newActs(0, H, K);
    this.ref = newActs(0, H, K);
    this.work = newActs(0, H, K);
    this.z = new Float64Array(this.layout.pooled);
    this.dz = new Float64Array(this.layout.pooled);
    this.u = new Float64Array(R);
    this.uPre = new Float64Array(R);
    this.du = new Float64Array(R);
    this.argmax = new Int32Array(H);
    this.tmp = new Float64Array(H);
    this.tmp2 = new Float64Array(H);
  }

  private ensure(n: number): void {
    if (n <= this.cap) return;
    const { hidden: H, rounds: K, features: F } = this.shape;
    this.cap = n;
    this.main = newActs(n, H, K);
    this.ref = newActs(n, H, K);
    this.work = newActs(n, H, K);
    this.refReady = false;
    this.refX = new Float64Array(n * F);
    this.refAlive = new Uint8Array(n);
    this.stamp = new Int32Array(n);
    this.lists = [];
    for (let k = 0; k <= K; k++) this.lists.push(new Int32Array(n));
    this.dh = new Float64Array(n * H);
    this.dhPrev = new Float64Array(n * H);
  }

  /** The input layer for one cell. */
  private inputCell(a: Acts, input: GraphInput, c: number): void {
    const { features: F, hidden: H } = this.shape;
    const L = this.layout;
    const p = this.params;
    const h0 = a.h[0] as Float64Array;
    const pre0 = a.pre0;
    const base = c * H;
    if (!input.alive[c]) {
      for (let i = 0; i < H; i++) {
        h0[base + i] = 0;
        pre0[base + i] = 0;
      }
      return;
    }
    const x = input.x;
    const xb = c * F;
    for (let i = 0; i < H; i++) {
      let s = p[L.b0 + i] as number;
      const wr = L.w0 + i * F;
      for (let f = 0; f < F; f++) s += (p[wr + f] as number) * (x[xb + f] as number);
      pre0[base + i] = s;
      h0[base + i] = Math.max(s, 0);
    }
  }

  /** Round `k` of messages for one cell. */
  private roundCell(a: Acts, input: GraphInput, k: number, c: number): void {
    const H = this.shape.hidden;
    const p = this.params;
    const { alive, outStart, out, inStart, inn } = input;
    const hp = a.h[k] as Float64Array;
    const hn = a.h[k + 1] as Float64Array;
    const pk = a.pre[k] as Float64Array;
    const ao = a.ao[k] as Float64Array;
    const ai = a.ai[k] as Float64Array;
    const W = this.layout.rounds[k] as { a: number; b: number; c: number; bias: number };
    const base = c * H;
    if (!alive[c]) {
      for (let i = 0; i < H; i++) {
        hn[base + i] = 0;
        pk[base + i] = 0;
        ao[base + i] = 0;
        ai[base + i] = 0;
      }
      return;
    }
    for (let i = 0; i < H; i++) {
      ao[base + i] = 0;
      ai[base + i] = 0;
    }
    for (let j = outStart[c] as number; j < (outStart[c + 1] as number); j++) {
      const t = out[j] as number;
      if (!alive[t]) continue;
      const tb = t * H;
      for (let i = 0; i < H; i++)
        ao[base + i] = (ao[base + i] as number) + 0.25 * (hp[tb + i] as number);
    }
    for (let j = inStart[c] as number; j < (inStart[c + 1] as number); j++) {
      const t = inn[j] as number;
      if (!alive[t]) continue;
      const tb = t * H;
      for (let i = 0; i < H; i++)
        ai[base + i] = (ai[base + i] as number) + 0.25 * (hp[tb + i] as number);
    }
    for (let i = 0; i < H; i++) {
      let s = p[W.bias + i] as number;
      const ra = W.a + i * H;
      const rb = W.b + i * H;
      const rc = W.c + i * H;
      for (let q = 0; q < H; q++) {
        s +=
          (p[ra + q] as number) * (hp[base + q] as number) +
          (p[rb + q] as number) * (ao[base + q] as number) +
          (p[rc + q] as number) * (ai[base + q] as number);
      }
      pk[base + i] = s;
      hn[base + i] = (hp[base + i] as number) + Math.max(s, 0);
    }
  }

  /** Pooling and readout over the last activations of `a`. */
  private readout(a: Acts, input: GraphInput, aliveCount: number): number {
    const { n, alive, g } = input;
    const { globals: G, hidden: H, rounds: K, readout: R } = this.shape;
    const L = this.layout;
    const p = this.params;
    const hK = a.h[K] as Float64Array;
    const z = this.z;
    const argmax = this.argmax;
    for (let i = 0; i < H; i++) {
      z[i] = 0;
      z[H + i] = 0;
      argmax[i] = -1;
    }
    for (let c = 0; c < n; c++) {
      if (!alive[c]) continue;
      const base = c * H;
      for (let i = 0; i < H; i++) {
        const v = hK[base + i] as number;
        z[i] = (z[i] as number) + v;
        if (argmax[i] === -1 || v > (z[H + i] as number)) {
          z[H + i] = v;
          argmax[i] = c;
        }
      }
    }
    const inv = aliveCount > 0 ? 1 / aliveCount : 0;
    for (let i = 0; i < H; i++) z[i] = (z[i] as number) * inv;
    for (let i = 0; i < G; i++) z[2 * H + i] = g[i] as number;
    const P = L.pooled;
    let logit = p[L.b2] as number;
    for (let r = 0; r < R; r++) {
      let s = p[L.rb + r] as number;
      const row = L.r1 + r * P;
      for (let i = 0; i < P; i++) s += (p[row + i] as number) * (z[i] as number);
      this.uPre[r] = s;
      const v = Math.max(s, 0);
      this.u[r] = v;
      logit += (p[L.w2 + r] as number) * v;
    }
    return logit;
  }

  /** The logit of the winning chance for the position. Keeps what `backward` needs. */
  forward(input: GraphInput): number {
    const n = input.n;
    const K = this.shape.rounds;
    this.ensure(n);
    this.last = input;
    const a = this.main;
    let aliveCount = 0;
    for (let c = 0; c < n; c++) {
      if (input.alive[c]) aliveCount++;
      this.inputCell(a, input, c);
    }
    this.aliveCount = aliveCount;
    for (let k = 0; k < K; k++) for (let c = 0; c < n; c++) this.roundCell(a, input, k, c);
    return this.readout(a, input, aliveCount);
  }

  /** Evaluates `input` in full and keeps it as the reference of `forwardDelta`. */
  setReference(input: GraphInput): number {
    const logit = this.forward(input);
    const { n } = input;
    const { hidden: H, features: F } = this.shape;
    copyActs(this.ref, this.main, n * H);
    copyActs(this.work, this.main, n * H);
    this.refX.set(input.x.subarray(0, n * F));
    this.refAlive.set(input.alive.subarray(0, n));
    this.refN = n;
    this.refOut = input.out;
    this.refReady = true;
    return logit;
  }

  /**
   * The same number as `forward(input)`, computed from the reference by
   * recomputing only the cells a change can reach. `backward` cannot follow it.
   */
  forwardDelta(input: GraphInput): number {
    const { n, x, alive, outStart, out, inStart, inn } = input;
    if (!this.refReady || n !== this.refN || out !== this.refOut) return this.forward(input);
    const { features: F, hidden: H, rounds: K } = this.shape;
    const refX = this.refX;
    const refAlive = this.refAlive;
    // Cells whose inputs differ from the reference.
    const l0 = this.lists[0] as Int32Array;
    let size = 0;
    let aliveCount = 0;
    for (let c = 0; c < n; c++) {
      const al = alive[c] as number;
      if (al) aliveCount++;
      let diff = al !== refAlive[c];
      if (!diff && al) {
        const b = c * F;
        for (let f = 0; f < F; f++)
          if (x[b + f] !== refX[b + f]) {
            diff = true;
            break;
          }
      }
      if (diff) l0[size++] = c;
    }
    if (size * 3 > n) return this.forward(input);
    this.last = null;
    const a = this.work;
    const sizes: number[] = [size];
    for (let i = 0; i < size; i++) this.inputCell(a, input, l0[i] as number);
    // Each round reaches one link further, both ways.
    const stamp = this.stamp;
    for (let k = 0; k < K; k++) {
      const prev = this.lists[k] as Int32Array;
      const next = this.lists[k + 1] as Int32Array;
      const mark = ++this.stampValue;
      let m = 0;
      const prevSize = sizes[k] as number;
      for (let i = 0; i < prevSize; i++) {
        const c = prev[i] as number;
        if (stamp[c] !== mark) {
          stamp[c] = mark;
          next[m++] = c;
        }
        for (let j = outStart[c] as number; j < (outStart[c + 1] as number); j++) {
          const t = out[j] as number;
          if (stamp[t] !== mark) {
            stamp[t] = mark;
            next[m++] = t;
          }
        }
        for (let j = inStart[c] as number; j < (inStart[c + 1] as number); j++) {
          const t = inn[j] as number;
          if (stamp[t] !== mark) {
            stamp[t] = mark;
            next[m++] = t;
          }
        }
      }
      sizes.push(m);
      for (let i = 0; i < m; i++) this.roundCell(a, input, k, next[i] as number);
    }
    const logit = this.readout(a, input, aliveCount);
    // Back to the reference for the next call.
    const r = this.ref;
    for (let i = 0; i < size; i++) {
      const base = (l0[i] as number) * H;
      copyRow(a.pre0, r.pre0, base, H);
      copyRow(a.h[0] as Float64Array, r.h[0] as Float64Array, base, H);
    }
    for (let k = 0; k < K; k++) {
      const list = this.lists[k + 1] as Int32Array;
      const m = sizes[k + 1] as number;
      for (let i = 0; i < m; i++) {
        const base = (list[i] as number) * H;
        copyRow(a.h[k + 1] as Float64Array, r.h[k + 1] as Float64Array, base, H);
        copyRow(a.pre[k] as Float64Array, r.pre[k] as Float64Array, base, H);
        copyRow(a.ao[k] as Float64Array, r.ao[k] as Float64Array, base, H);
        copyRow(a.ai[k] as Float64Array, r.ai[k] as Float64Array, base, H);
      }
    }
    return logit;
  }

  /**
   * Adds `dlogit × ∂logit/∂params` to `grad`, for the position of the last
   * `forward` call.
   */
  backward(dlogit: number, grad: Float64Array): void {
    const input = this.last;
    if (!input) throw new Error('backward needs a forward pass first');
    const { n, x, alive, outStart, out, inStart, inn } = input;
    const { features: F, hidden: H, rounds: K, readout: R } = this.shape;
    const L = this.layout;
    const p = this.params;
    const P = L.pooled;
    const z = this.z;
    const dz = this.dz;
    dz.fill(0);

    grad[L.b2] = (grad[L.b2] as number) + dlogit;
    for (let r = 0; r < R; r++) {
      grad[L.w2 + r] = (grad[L.w2 + r] as number) + dlogit * (this.u[r] as number);
      const d = (this.uPre[r] as number) > 0 ? dlogit * (p[L.w2 + r] as number) : 0;
      this.du[r] = d;
      if (d === 0) continue;
      grad[L.rb + r] = (grad[L.rb + r] as number) + d;
      const row = L.r1 + r * P;
      for (let i = 0; i < P; i++) {
        grad[row + i] = (grad[row + i] as number) + d * (z[i] as number);
        dz[i] = (dz[i] as number) + d * (p[row + i] as number);
      }
    }

    // Back through the pooling.
    let dh = this.dh;
    let dhPrev = this.dhPrev;
    const inv = this.aliveCount > 0 ? 1 / this.aliveCount : 0;
    for (let c = 0; c < n; c++) {
      const base = c * H;
      if (!alive[c]) {
        for (let i = 0; i < H; i++) dh[base + i] = 0;
        continue;
      }
      for (let i = 0; i < H; i++) dh[base + i] = (dz[i] as number) * inv;
    }
    for (let i = 0; i < H; i++) {
      const c = this.argmax[i] as number;
      if (c >= 0) dh[c * H + i] = (dh[c * H + i] as number) + (dz[H + i] as number);
    }

    // Back through the rounds.
    const dpre = this.tmp;
    const dagg = this.tmp2;
    for (let k = K - 1; k >= 0; k--) {
      const hp = this.main.h[k] as Float64Array;
      const pk = this.main.pre[k] as Float64Array;
      const ao = this.main.ao[k] as Float64Array;
      const ai = this.main.ai[k] as Float64Array;
      const W = L.rounds[k] as { a: number; b: number; c: number; bias: number };
      // The residual path.
      for (let i = 0; i < n * H; i++) dhPrev[i] = dh[i] as number;
      for (let c = 0; c < n; c++) {
        if (!alive[c]) continue;
        const base = c * H;
        let any = false;
        for (let i = 0; i < H; i++) {
          const d = (pk[base + i] as number) > 0 ? (dh[base + i] as number) : 0;
          dpre[i] = d;
          if (d !== 0) any = true;
        }
        if (!any) continue;
        for (let i = 0; i < H; i++) {
          const d = dpre[i] as number;
          if (d === 0) continue;
          grad[W.bias + i] = (grad[W.bias + i] as number) + d;
          const ra = W.a + i * H;
          const rb = W.b + i * H;
          const rc = W.c + i * H;
          for (let q = 0; q < H; q++) {
            grad[ra + q] = (grad[ra + q] as number) + d * (hp[base + q] as number);
            grad[rb + q] = (grad[rb + q] as number) + d * (ao[base + q] as number);
            grad[rc + q] = (grad[rc + q] as number) + d * (ai[base + q] as number);
          }
        }
        // Self term.
        for (let q = 0; q < H; q++) {
          let s = 0;
          for (let i = 0; i < H; i++) s += (p[W.a + i * H + q] as number) * (dpre[i] as number);
          dhPrev[base + q] = (dhPrev[base + q] as number) + s;
        }
        // Outlets.
        for (let q = 0; q < H; q++) {
          let s = 0;
          for (let i = 0; i < H; i++) s += (p[W.b + i * H + q] as number) * (dpre[i] as number);
          dagg[q] = 0.25 * s;
        }
        for (let j = outStart[c] as number; j < (outStart[c + 1] as number); j++) {
          const t = out[j] as number;
          if (!alive[t]) continue;
          const tb = t * H;
          for (let q = 0; q < H; q++)
            dhPrev[tb + q] = (dhPrev[tb + q] as number) + (dagg[q] as number);
        }
        // Inlets.
        for (let q = 0; q < H; q++) {
          let s = 0;
          for (let i = 0; i < H; i++) s += (p[W.c + i * H + q] as number) * (dpre[i] as number);
          dagg[q] = 0.25 * s;
        }
        for (let j = inStart[c] as number; j < (inStart[c + 1] as number); j++) {
          const t = inn[j] as number;
          if (!alive[t]) continue;
          const tb = t * H;
          for (let q = 0; q < H; q++)
            dhPrev[tb + q] = (dhPrev[tb + q] as number) + (dagg[q] as number);
        }
      }
      const swap = dh;
      dh = dhPrev;
      dhPrev = swap;
    }

    // Input layer.
    const pre0 = this.main.pre0;
    for (let c = 0; c < n; c++) {
      if (!alive[c]) continue;
      const base = c * H;
      const xb = c * F;
      for (let i = 0; i < H; i++) {
        if ((pre0[base + i] as number) <= 0) continue;
        const d = dh[base + i] as number;
        if (d === 0) continue;
        grad[L.b0 + i] = (grad[L.b0 + i] as number) + d;
        const wr = L.w0 + i * F;
        for (let f = 0; f < F; f++)
          grad[wr + f] = (grad[wr + f] as number) + d * (x[xb + f] as number);
      }
    }
  }
}

export function sigmoid(v: number): number {
  return 1 / (1 + Math.exp(-v));
}

/** Adam optimiser state over a flat parameter vector. */
export interface AdamState {
  readonly m: Float64Array;
  readonly v: Float64Array;
  /** Steps taken. */
  t: number;
}

export interface AdamSettings {
  readonly rate: number;
  readonly beta1: number;
  readonly beta2: number;
  readonly epsilon: number;
  /** Gradient norm above which a step is scaled down; 0 for none. */
  readonly clip: number;
}

export const defaultAdam: AdamSettings = {
  rate: 1e-3,
  beta1: 0.9,
  beta2: 0.999,
  epsilon: 1e-8,
  clip: 0,
};

export function createAdam(size: number): AdamState {
  return { m: new Float64Array(size), v: new Float64Array(size), t: 0 };
}

/** One step of Adam: moves `params` against `grad` (a gradient of the loss). */
export function adamStep(
  params: Vec,
  grad: Float64Array,
  state: AdamState,
  settings: AdamSettings,
  rate = settings.rate,
): void {
  const { beta1, beta2, epsilon, clip } = settings;
  let scale = 1;
  if (clip > 0) {
    let norm = 0;
    for (let i = 0; i < grad.length; i++) norm += (grad[i] as number) ** 2;
    norm = Math.sqrt(norm);
    if (norm > clip) scale = clip / norm;
  }
  state.t++;
  const c1 = 1 - beta1 ** state.t;
  const c2 = 1 - beta2 ** state.t;
  const { m, v } = state;
  for (let i = 0; i < params.length; i++) {
    const gi = (grad[i] as number) * scale;
    const mi = beta1 * (m[i] as number) + (1 - beta1) * gi;
    const vi = beta2 * (v[i] as number) + (1 - beta2) * gi * gi;
    m[i] = mi;
    v[i] = vi;
    params[i] = (params[i] as number) - (rate * (mi / c1)) / (Math.sqrt(vi / c2) + epsilon);
  }
}
