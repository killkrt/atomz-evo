import { useEffect, useId, useRef, useState } from 'react';
import { type AnimationSpeed, useSettings } from '../app/settings.ts';
import { strings } from '../app/strings.ts';
import { sound } from '../audio/sound.ts';
import { Button } from './Button.tsx';
import { Segmented } from './Segmented.tsx';

const speeds: readonly AnimationSpeed[] = ['slow', 'normal', 'fast'];

/** A button that opens a small panel of settings: animation, motion and sound. */
export function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const settings = useSettings();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      <Button
        aria-label={open ? strings.closeSettings : strings.settings}
        aria-expanded={open}
        aria-controls={panelId}
        title={strings.settings}
        data-testid="settings"
        className="!px-0"
        onClick={() => {
          sound.ui('click');
          setOpen(!open);
        }}
      >
        <GearIcon />
      </Button>
      {open && (
        <section
          id={panelId}
          aria-label={strings.settings}
          data-testid="settings-panel"
          className="absolute top-full right-0 z-20 mt-2 w-[300px] rounded-[22px] bg-panel-strong p-4 shadow-[0_12px_40px_rgb(31_38_44/0.14)] ring-1 ring-line backdrop-blur-xl"
        >
          <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-soft">
            {strings.animationLabel}
          </p>
          <Segmented
            compact
            label={strings.animationLabel}
            value={settings.speed}
            onChange={(speed) => {
              sound.ui('click');
              useSettings.setState({ speed });
            }}
            options={speeds.map((s) => ({
              value: s,
              label: strings.animationSpeeds[s],
              testId: `speed-${s}`,
            }))}
          />
          <Toggle
            label={strings.reducedMotion}
            hint={strings.reducedMotionHint}
            on={settings.reducedMotion}
            testId="reduced-motion"
            onChange={(reducedMotion) => useSettings.setState({ reducedMotion })}
          />
          <p className="mt-4 mb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-soft">
            {strings.soundLabel}
          </p>
          <Toggle
            label={strings.soundOn}
            on={!settings.muted}
            testId="sound-on"
            onChange={(on) => useSettings.setState({ muted: !on })}
          />
          <label className="mt-1 flex min-h-11 items-center gap-3 text-[14px] font-medium">
            <span className="w-16 shrink-0">{strings.volume}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(settings.volume * 100)}
              disabled={settings.muted}
              data-testid="volume"
              className="h-11 flex-1 accent-[var(--color-ink)] disabled:opacity-40"
              onChange={(e) => useSettings.setState({ volume: Number(e.target.value) / 100 })}
              onPointerUp={() => sound.ui('click')}
            />
          </label>
        </section>
      )}
    </div>
  );
}

function Toggle({
  label,
  hint,
  on,
  testId,
  onChange,
}: {
  label: string;
  hint?: string;
  on: boolean;
  testId: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-testid={testId}
      onClick={() => {
        sound.ui('toggle');
        onChange(!on);
      }}
      className="mt-2 flex min-h-11 w-full items-center gap-3 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-ink"
    >
      <span className="flex-1">
        <span className="block text-[14px] font-medium">{label}</span>
        {hint && <span className="block text-[12px] text-ink-soft">{hint}</span>}
      </span>
      <span
        aria-hidden="true"
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-ink' : 'bg-ink/15'}`}
      >
        <span
          className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-[left] ${on ? 'left-6' : 'left-1'}`}
        />
      </span>
    </button>
  );
}

function GearIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </svg>
  );
}
