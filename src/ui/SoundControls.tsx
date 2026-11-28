import { Popover } from 'radix-ui';
import { type CSSProperties, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSettings } from '../app/settings.ts';
import { strings } from '../app/strings.ts';
import { music } from '../audio/music.ts';
import { sound } from '../audio/sound.ts';
import { Button } from './kit/Button.tsx';
import { Icon } from './kit/Icon.tsx';
import { Slider } from './kit/Slider.tsx';
import { Toggle } from './kit/Toggle.tsx';

/** Sound on or off, and the volumes of the music and of the sound effects. */
export function SoundSettings({ idPrefix = '' }: { idPrefix?: string }) {
  const muted = useSettings((s) => s.muted);
  const volume = useSettings((s) => s.volume);
  const musicVolume = useSettings((s) => s.musicVolume);
  return (
    <>
      <Toggle
        label={strings.soundOn}
        on={!muted}
        testId={`${idPrefix}sound-on`}
        onChange={(on) => useSettings.setState({ muted: !on })}
      />
      <VolumeRow
        label={strings.musicVolume}
        value={musicVolume}
        disabled={muted}
        testId={`${idPrefix}music-volume`}
        onChange={(musicVolume) => useSettings.setState({ musicVolume })}
      />
      <NowPlaying silent={muted || musicVolume === 0} idPrefix={idPrefix} />
      <VolumeRow
        label={strings.effectsVolume}
        value={volume}
        disabled={muted}
        testId={`${idPrefix}volume`}
        onChange={(volume) => useSettings.setState({ volume })}
        // The effects are heard as they are set.
        onCommit={() => sound.ui('click')}
      />
    </>
  );
}

/** The title of the track playing, a pause button and a button to the next track. */
function NowPlaying({ silent, idPrefix }: { silent: boolean; idPrefix: string }) {
  const { title, paused } = useSyncExternalStore(music.subscribe, music.getView);
  const off = silent || title === null;
  return (
    <div className="flex min-h-11 items-center gap-3">
      <Marquee
        text={off ? strings.musicSilent : (title ?? '')}
        label={off ? '' : `${strings.musicNowPlaying}: `}
        testId={`${idPrefix}music-title`}
      />
      <Button
        icon
        variant="quiet"
        disabled={off}
        aria-label={paused ? strings.musicPlay : strings.musicPause}
        title={paused ? strings.musicPlay : strings.musicPause}
        data-testid={`${idPrefix}music-pause`}
        onClick={() => music.setPaused(!paused)}
      >
        <Icon name={paused ? 'play' : 'pause'} size={18} />
      </Button>
      <Button
        icon
        variant="quiet"
        disabled={off}
        aria-label={strings.musicNext}
        title={strings.musicNext}
        data-testid={`${idPrefix}music-next`}
        onClick={() => music.skip()}
      >
        <Icon name="skip" size={18} />
      </Button>
    </div>
  );
}

/** Pixels per second the overflowing part of a line slides at. */
const MARQUEE_SPEED = 28;

/**
 * One line of small text; when it does not fit, it slides to its end and back
 * (still, cut with an ellipsis, under reduced motion).
 */
function Marquee({ text, label, testId }: { text: string; label: string; testId: string }) {
  const reduced = useSettings((s) => s.reducedMotion);
  const box = useRef<HTMLParagraphElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the overflow is measured again for each text.
  useLayoutEffect(() => {
    const b = box.current;
    const l = line.current;
    if (!b || !l) return;
    const measure = () => {
      const pad = getComputedStyle(b);
      const room = b.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
      setShift(Math.max(0, Math.ceil(l.getBoundingClientRect().width - room)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(b);
    return () => observer.disconnect();
  }, [text]);
  const moving = shift > 0 && !reduced;
  // One way: the slide takes 60% of the time, the rests the other 40%.
  const style = moving
    ? ({
        '--marquee-shift': `-${shift}px`,
        '--marquee-time': `${(shift / MARQUEE_SPEED / 0.6).toFixed(2)}s`,
      } as CSSProperties)
    : undefined;
  return (
    <p
      ref={box}
      className={`min-w-0 flex-1 overflow-hidden whitespace-nowrap text-small text-ink-soft ${
        moving ? 'marquee-box' : 'text-ellipsis'
      }`}
      title={text}
      data-testid={testId}
    >
      <span className="sr-only">{label}</span>
      <span ref={line} className={moving ? 'marquee-line inline-block' : ''} style={style}>
        {text}
      </span>
    </p>
  );
}

function VolumeRow({
  label,
  value,
  disabled,
  testId,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  disabled: boolean;
  testId: string;
  onChange: (value: number) => void;
  onCommit?: () => void;
}) {
  return (
    <div className="mt-1 flex min-h-11 items-center gap-4">
      <span className="w-16 shrink-0 text-body font-medium">{label}</span>
      <Slider
        label={label}
        value={Math.round(value * 100)}
        step={5}
        disabled={disabled}
        testId={testId}
        onChange={(v) => onChange(v / 100)}
        {...(onCommit ? { onCommit } : {})}
      />
    </div>
  );
}

/** A round button that opens the sound controls beside it, on every screen that has one. */
export function SoundButton({ align = 'end' }: { align?: 'start' | 'end' }) {
  const off = useSettings((s) => s.muted || (s.volume === 0 && s.musicVolume === 0));
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          icon
          aria-label={strings.soundButton}
          title={strings.soundButton}
          data-testid="sound-button"
        >
          <Icon name={off ? 'soundOff' : 'sound'} />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align={align}
          sideOffset={8}
          collisionPadding={16}
          aria-label={strings.soundButton}
          data-testid="sound-panel"
          className="z-50 w-[min(320px,calc(100vw-32px))] rounded-card bg-panel-strong px-5 pt-3 pb-3 shadow-panel ring-1 ring-line backdrop-blur-xl data-[state=open]:animate-pop-in"
        >
          <SoundSettings idPrefix="quick-" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
