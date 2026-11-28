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
 * down or paused, so nothing streams that nobody hears. The sound panel shows
 * the title of the track and can pause it or skip to the next one.
 */

/**
 * The tracks: every MP3 or AAC file in `audio/music/`, as URLs the build
 * resolves (each emitted as a file of its own, fetched only when it plays).
 * The title is the file name without its extension, taken from the source
 * path because the built URL carries a hash.
 */
export const TRACKS: readonly { url: string; title: string }[] = Object.entries(
  import.meta.glob<string>('../../audio/music/*.{mp3,m4a}', {
    query: '?url',
    import: 'default',
    eager: true,
  }),
)
  .map(([path, url]) => ({
    url,
    title: (path.split('/').pop() ?? path).replace(/\.[^.]+$/, ''),
  }))
  .sort((a, b) => a.title.localeCompare(b.title));

/** Seconds for the music to come in at the start, and to come and go when paused. */
const FADE_IN = 2.5;
const FADE = 0.35;

/** What the music is doing (debug interface and tests). */
export interface MusicState {
  /** The URL of the track loaded now, or null before the first gesture. */
  track: string | null;
  /** Its title. */
  title: string | null;
  playing: boolean;
  /** Paused by the player, with the pause button. */
  paused: boolean;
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

/** What the sound panel shows: the track's title, and whether the player paused it. */
export interface MusicView {
  title: string | null;
  paused: boolean;
}

export class MusicPlayer {
  private ctx: AudioContext | null = null;
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private order: number[] = [];
  private at = -1;
  private volume = 0.5;
  private muted = false;
  private paused = false;
  private view: MusicView = { title: null, paused: false };
  private readonly listeners = new Set<() => void>();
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

  /** Pauses or resumes the music, apart from its volume (not kept between visits). */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.update();
    this.changed();
  }

  /** Moves on to the next track now; a paused player plays again. */
  skip(): void {
    if (!this.el) return;
    this.paused = false;
    this.next();
    this.update();
  }

  /** Calls `listener` whenever the view changes; returns the unsubscribe. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The same object until the title or the pause changes (`useSyncExternalStore`). */
  getView = (): MusicView => this.view;

  get state(): MusicState {
    const el = this.el;
    const track = this.current();
    return {
      track: track?.url ?? null,
      title: track?.title ?? null,
      playing: el !== null && !el.paused,
      paused: this.paused,
      level: this.level(),
      requested: [...this.requested],
    };
  }

  private current(): { url: string; title: string } | null {
    return this.el && this.at >= 0 ? (TRACKS[this.order[this.at] as number] ?? null) : null;
  }

  private changed(): void {
    const title = this.failures >= TRACKS.length ? null : (this.current()?.title ?? null);
    if (title === this.view.title && this.paused === this.view.paused) return;
    this.view = { title, paused: this.paused };
    for (const listener of this.listeners) listener();
  }

  private audible(): boolean {
    return this.level() > 0 && !this.paused && !document.hidden;
  }

  /** Perceived loudness follows the square of the setting, like the sound effects. */
  private level(): number {
    return this.muted ? 0 : this.volume * this.volume;
  }

  /** Plays or pauses the music for the volume, mute, pause and visibility of now. */
  private update(): void {
    const ctx = this.ctx;
    if (!ctx || this.failures >= TRACKS.length) return;
    const level = this.level();
    const audible = this.audible();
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
      else this.changed();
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
    const track = (TRACKS[this.order[this.at] as number] as { url: string }).url;
    this.requested.push(track);
    el.src = track;
    if (this.audible()) void el.play().catch(() => undefined);
    this.changed();
  }
}

export const music = new MusicPlayer();
