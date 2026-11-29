/**
 * Sound effects, synthesised with the Web Audio API: no sound files, and no music is played.
 * The board's animation cues (render/cues.ts) say what to play and when, so
 * every sound comes from an engine event and lands with the picture.
 *
 * The audio context starts on the first user gesture (browsers keep it silent
 * until then). Bursts rise in pitch wave by wave through a chain reaction, and
 * a wave with many bursts plays one fuller sound rather than many at once.
 */

import type { Cue } from '../render/cues.ts';

export type UiSound = 'click' | 'toggle';

/** The names of the sounds played, most recent last (debug interface and tests). */
export type SoundName =
  | 'place'
  | 'burst'
  | 'land'
  | 'capture'
  | 'chainCut'
  | 'spellSpawn'
  | 'spellClaim'
  | 'spellLost'
  | 'aim'
  | 'skip'
  | 'remove'
  | 'convert'
  | 'pulverize'
  | 'eliminated'
  | 'victory'
  | 'refuse'
  | 'click'
  | 'toggle';

/** A pentatonic scale: rising bursts always sound consonant. */
const SCALE = [0, 2, 4, 7, 9];

function semitone(step: number): number {
  const octave = Math.floor(step / SCALE.length);
  return octave * 12 + (SCALE[step % SCALE.length] as number);
}

export class SoundBoard {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private volume = 0.7;
  private muted = false;
  /** When the last sound of each kind started (context time), to thin out repeats. */
  private last = new Map<SoundName, number>();
  readonly log: SoundName[] = [];

  /** Starts the audio context; call from a user gesture. Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      // iOS also leaves a context 'interrupted' (a call, the page in the
      // background) until a gesture resumes it.
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed')
        void this.ctx.resume().catch(() => undefined);
      return;
    }
    const Ctor =
      window.AudioContext ??
      (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    const master = ctx.createGain();
    master.gain.value = this.level();
    master.connect(comp).connect(ctx.destination);
    // One second of white noise, reused for every noisy sound.
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }
    this.ctx = ctx;
    this.master = master;
    this.noise = noise;
  }

  /** The audio context, once a gesture has started it. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    this.applyLevel();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyLevel();
  }

  private level(): number {
    return this.muted ? 0 : this.volume * this.volume * 0.9;
  }

  private applyLevel(): void {
    if (this.ctx && this.master)
      this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.03);
  }

  /** Plays the sound of an animation cue. */
  cue(cue: Cue): void {
    switch (cue.kind) {
      case 'place':
        // A pawn set down: a soft knock on stone, a faint click, and a small glassy ring
        // for the orb. It falls in pitch, so it settles rather than springs (the M4 sound
        // rose and sounded like a spring). A slight random detune keeps repeats from
        // sounding mechanical.
        this.play('place', () => {
          const d = 1 + (Math.random() - 0.5) * 0.05;
          this.pluck(260 * d, 0.11, 0.45, 'sine', 0.62);
          // The knock's upper partial, so it still reads on small laptop and tablet speakers.
          this.pluck(520 * d, 0.05, 0.09, 'triangle', 0.7);
          this.hiss(0.022, 3600, 0.1, 1.4);
          this.bell(1175 * d, 0.28, 0.045, 0.012);
        });
        break;
      case 'burst': {
        // Up the scale with every wave, then holding at the top for very long chains.
        const step = Math.min(cue.wave - 1, 14);
        const f = 196 * 2 ** (semitone(step) / 12);
        const weight = Math.min(1, 0.55 + Math.log2(cue.cells) * 0.15);
        this.play('burst', () => {
          this.pluck(f, 0.22, 0.42 * weight, 'triangle', 0.5);
          this.pluck(f * 2, 0.12, 0.16 * weight, 'sine', 1);
          this.hiss(0.09, 2400, 0.2 * weight, 1.2);
        });
        break;
      }
      case 'land':
        if (cue.captured === 0) return;
        this.play('capture', () => {
          const step = Math.min(cue.wave + 2, 16);
          this.pluck(392 * 2 ** (semitone(step) / 12), 0.12, 0.12, 'sine', 1);
        });
        break;
      case 'chainCut':
        this.play('chainCut', () => this.sweep(900, 160, 0.5, 0.22, 'sine'));
        break;
      case 'spellSpawn':
        this.play('spellSpawn', () => {
          for (const [i, s] of [0, 4, 7, 12].entries())
            this.bell(988 * 2 ** (s / 12), 0.45, 0.07, i * 0.06);
        });
        break;
      case 'spellClaim':
        this.play('spellClaim', () => {
          this.sweep(380, 1180, 0.28, 0.14, 'triangle');
          this.bell(1318, 0.5, 0.1, 0.2);
        });
        break;
      case 'spellLost':
        this.play('spellLost', () => this.sweep(700, 300, 0.3, 0.07, 'sine'));
        break;
      case 'aim':
        this.play('aim', () => {
          this.bell(880, 0.3, 0.08);
          this.bell(1320, 0.3, 0.06, 0.08);
        });
        break;
      case 'skip':
        this.play('skip', () => {
          this.sweep(520, 180, 0.42, 0.22, 'triangle');
          this.pluck(1760, 0.1, 0.06, 'sine', 1, 0.06);
        });
        break;
      case 'remove':
        this.play('remove', () => {
          this.pluck(440, 0.18, 0.28, 'triangle', 0.6);
          this.sweep(660, 1400, 0.4, 0.08, 'sine', 0.06);
        });
        break;
      case 'convert':
        this.play('convert', () => {
          this.wobble(330, 0.55, 0.2);
          this.bell(990, 0.5, 0.1, 0.3);
        });
        break;
      case 'pulverize':
        this.play('pulverize', () => {
          this.hiss(0.08, 3200, 0.45, 0.8);
          this.rumble(0.9, 0.55);
        });
        break;
      case 'eliminated':
        this.play('eliminated', () => {
          for (const [i, s] of [7, 3, 0, -5].entries())
            this.pluck(330 * 2 ** (s / 12), 0.5, 0.18, 'triangle', 0.4, i * 0.13);
        });
        break;
      case 'victory':
        this.play('victory', () => {
          const notes = [0, 4, 7, 12, 16, 19, 24];
          for (const [i, s] of notes.entries()) this.bell(392 * 2 ** (s / 12), 1.2, 0.12, i * 0.09);
          this.pluck(196, 1.4, 0.2, 'triangle', 0.3, 0.63);
        });
        break;
      case 'refuse':
        this.play('refuse', () => this.pluck(150, 0.12, 0.22, 'square', 0.25));
        break;
    }
  }

  /** Plays an interface sound. */
  ui(sound: UiSound): void {
    if (sound === 'click') this.play('click', () => this.pluck(1200, 0.05, 0.08, 'sine', 1));
    else this.play('toggle', () => this.pluck(900, 0.07, 0.1, 'triangle', 1));
  }

  // ------------------------------------------------------------- voices

  private play(name: SoundName, voice: () => void): void {
    this.log.push(name);
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    const ctx = this.ctx;
    if (!ctx || this.muted || this.volume === 0 || ctx.state !== 'running') return;
    // The same sound twice within 35 ms is heard as one.
    const at = this.last.get(name) ?? -1;
    if (ctx.currentTime - at < 0.035) return;
    this.last.set(name, ctx.currentTime);
    voice();
  }

  private envelope(gain: GainNode, start: number, peak: number, length: number): void {
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  }

  /** A plucked tone that glides by `glide` (frequency ratio) over its length. */
  private pluck(
    f: number,
    length: number,
    peak: number,
    type: OscillatorType,
    glide: number,
    delay = 0,
  ): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (glide !== 1) osc.frequency.exponentialRampToValueAtTime(f * glide, t + length);
    const g = ctx.createGain();
    this.envelope(g, t, peak, length);
    osc.connect(g).connect(this.master as GainNode);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  /** A bell: a sine with a quieter inharmonic partial. */
  private bell(f: number, length: number, peak: number, delay = 0): void {
    this.pluck(f, length, peak, 'sine', 1, delay);
    this.pluck(f * 2.76, length * 0.5, peak * 0.3, 'sine', 1, delay);
  }

  /** A tone sliding from one frequency to another. */
  private sweep(
    from: number,
    to: number,
    length: number,
    peak: number,
    type: OscillatorType,
    delay = 0,
  ): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + length * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(g).connect(this.master as GainNode);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  /** A tone whose pitch wavers as it rises: a swirl. */
  private wobble(f: number, length: number, peak: number): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 2, t + length);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 11;
    const depth = ctx.createGain();
    depth.gain.value = f * 0.06;
    lfo.connect(depth).connect(osc.frequency);
    const g = ctx.createGain();
    this.envelope(g, t, peak, length);
    osc.connect(g).connect(this.master as GainNode);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + length + 0.05);
    lfo.stop(t + length + 0.05);
  }

  /** A burst of filtered noise. */
  private hiss(length: number, cutoff: number, peak: number, q: number): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoff;
    filter.Q.value = q;
    const g = ctx.createGain();
    this.envelope(g, t, peak, length);
    src
      .connect(filter)
      .connect(g)
      .connect(this.master as GainNode);
    src.start(t, Math.random() * 0.5);
    src.stop(t + length + 0.05);
  }

  /** Low noise falling away: stone breaking up. */
  private rumble(length: number, peak: number): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, t);
    filter.frequency.exponentialRampToValueAtTime(90, t + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src
      .connect(filter)
      .connect(g)
      .connect(this.master as GainNode);
    src.start(t);
    src.stop(t + length + 0.05);
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(90, t);
    thud.frequency.exponentialRampToValueAtTime(40, t + 0.4);
    const tg = ctx.createGain();
    this.envelope(tg, t, peak * 0.8, 0.45);
    thud.connect(tg).connect(this.master as GainNode);
    thud.start(t);
    thud.stop(t + 0.5);
  }
}

export const sound = new SoundBoard();
