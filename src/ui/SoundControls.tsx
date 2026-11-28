import { Popover } from 'radix-ui';
import { useSettings } from '../app/settings.ts';
import { strings } from '../app/strings.ts';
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
