/**
 * The music: the tracks in `audio/music/`, played one after another in a
 * shuffled order, over and over. They are the only audio files of the game
 * (user decision); the sound effects stay synthesised (`sound.ts`).
 *
 * Nothing is downloaded when the page opens: a track is asked for only when it
 * is about to play, and an audio element streams it as it plays. The element
 * plays through the Web Audio context of the sound effects, so its volume can
 * be set everywhere (iPadOS ignores the volume of a media element). Browsers
 * allow sound only after a gesture, so the music starts on the first one. It
 * stops while the page is hidden and while it is muted or turned all the way
 * down, so nothing streams that nobody hears.
 */

/** The tracks, as URLs the build resolves. Each is fetched only when it plays. */
export const TRACKS: readonly string[] = [
  new URL('../../audio/music/Liminal.mp3', import.meta.url).href,
  new URL('../../audio/music/YLaSeda.mp3', import.meta.url).href,
  new URL('../../audio/music/Enigmatic Loop.m4a', import.meta.url).href,
  new URL('../../audio/music/N1 in da house (instrumental alt version).mp3', import.meta.url).href,
];

/** Seconds for the music to come in at the start, and to come and go when paused. */
const FADE_IN = 2.5;
const FADE = 0.35;

/** What the music is doing (debug interface and tests). */
export interface MusicState {
  /** The track loaded now, or null before the first gesture. */
  track: string | null;
  playing: boolean;
  /** The gain applied, 0–1. */
  level: number;
  /** Every track asked for so far, in order. */
  requested: string[];
}

function shuffled(n: number): number[] {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j] as number, out[i] as number];
  }
  return out;
}

export class MusicPlayer {
  private ctx: AudioContext | null = null;
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private order: number[] = [];
  private at = -1;
  private volume = 0.5;
  private muted = false;
  /** Tracks that failed to load in a row; when all have, the music gives up. */
  private failures = 0;
  private pauseTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly requested: string[] = [];

  /**
   * Starts the music in the context of the sound effects; call from a user
   * gesture, after the context exists. Safe to call repeatedly.
   */
  start(ctx: AudioContext | null): void {
    if (!ctx) return;
    if (!this.ctx) {
      this.ctx = ctx;
      document.addEventListener('visibilitychange', () => this.update());
    }
    this.update();
  }

  /** 0 to 1. */
  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    this.update();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.update();
  }

  get state(): MusicState {
    const el = this.el;
    return {
      track: el && this.at >= 0 ? (TRACKS[this.order[this.at] as number] ?? null) : null,
      playing: el !== null && !el.paused,
      level: this.level(),
      requested: [...this.requested],
    };
  }

  /** Perceived loudness follows the square of the setting, like the sound effects. */
  private level(): number {
    return this.muted ? 0 : this.volume * this.volume;
  }

  /** Plays or pauses the music for the volume, mute and visibility of now. */
  private update(): void {
    const ctx = this.ctx;
    if (!ctx || this.failures >= TRACKS.length) return;
    const level = this.level();
    const audible = level > 0 && !document.hidden;
    if (!audible) {
      if (!this.el || !this.gain) return;
      this.gain.gain.setTargetAtTime(0, ctx.currentTime, FADE / 3);
      clearTimeout(this.pauseTimer);
      this.pauseTimer = setTimeout(() => this.el?.pause(), FADE * 1000);
      return;
    }
    clearTimeout(this.pauseTimer);
    const first = !this.el;
    const { el, gain } = this.element(ctx);
    gain.gain.setTargetAtTime(level, ctx.currentTime, (first ? FADE_IN : FADE) / 3);
    if (first) this.next();
    else if (el.paused) void el.play().catch(() => undefined);
  }

  /** The audio element and its gain, made on first use. */
  private element(ctx: AudioContext): { el: HTMLAudioElement; gain: GainNode } {
    if (this.el && this.gain) return { el: this.el, gain: this.gain };
    const el = new Audio();
    el.preload = 'auto';
    const gain = ctx.createGain();
    gain.gain.value = 0;
    ctx.createMediaElementSource(el).connect(gain).connect(ctx.destination);
    el.addEventListener('ended', () => this.next());
    el.addEventListener('playing', () => {
      this.failures = 0;
    });
    // A track the browser cannot play (a format it lacks) is skipped.
    el.addEventListener('error', () => {
      this.failures++;
      if (this.failures < TRACKS.length) this.next();
    });
    this.el = el;
    this.gain = gain;
    return { el, gain };
  }

  /** Moves on to the next track of the shuffled order, reshuffled at each round. */
  private next(): void {
    const el = this.el;
    if (!el) return;
    this.at++;
    if (this.at >= this.order.length) {
      const last = this.order[this.order.length - 1];
      this.order = shuffled(TRACKS.length);
      // A new round never starts with the track that just ended.
      if (this.order.length > 1 && this.order[0] === last)
        this.order.push(this.order.shift() as number);
      this.at = 0;
    }
    const track = TRACKS[this.order[this.at] as number] as string;
    this.requested.push(track);
    el.src = track;
    if (this.level() > 0 && !document.hidden) void el.play().catch(() => undefined);
  }
}

export const music = new MusicPlayer();
