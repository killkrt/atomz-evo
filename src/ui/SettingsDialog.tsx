import { type AnimationSpeed, QUALITY_SETTINGS, useSettings } from '../app/settings.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { sound } from '../audio/sound.ts';
import { Dialog } from './kit/Dialog.tsx';
import { Label } from './kit/Panel.tsx';
import { Segmented } from './kit/Segmented.tsx';
import { Slider } from './kit/Slider.tsx';
import { Toggle } from './kit/Toggle.tsx';

const speeds: readonly AnimationSpeed[] = ['slow', 'normal', 'fast'];

/** Settings: animation, motion, sound and graphics. Kept on the device. */
export function SettingsDialog() {
  const open = useHud((s) => s.settingsOpen);
  const settings = useSettings();
  return (
    <Dialog
      open={open}
      onOpenChange={(settingsOpen) => useHud.setState({ settingsOpen })}
      title={strings.settings}
      testId="settings-panel"
      width={440}
    >
      <section className="mb-5">
        <Label>{strings.animationLabel}</Label>
        <Segmented
          label={strings.animationLabel}
          value={settings.speed}
          onChange={(speed) => useSettings.setState({ speed })}
          options={speeds.map((s) => ({
            value: s,
            label: strings.animationSpeeds[s],
            testId: `speed-${s}`,
          }))}
        />
        <div className="mt-2">
          <Toggle
            label={strings.reducedMotion}
            hint={strings.reducedMotionHint}
            on={settings.reducedMotion}
            testId="reduced-motion"
            onChange={(reducedMotion) => useSettings.setState({ reducedMotion })}
          />
        </div>
      </section>
      <section className="mb-5">
        <Label>{strings.soundLabel}</Label>
        <Toggle
          label={strings.soundOn}
          on={!settings.muted}
          testId="sound-on"
          onChange={(on) => useSettings.setState({ muted: !on })}
        />
        <div className="mt-1 flex min-h-11 items-center gap-4">
          <span className="w-16 shrink-0 text-body font-medium">{strings.volume}</span>
          <Slider
            label={strings.volume}
            value={Math.round(settings.volume * 100)}
            step={5}
            disabled={settings.muted}
            testId="volume"
            onChange={(v) => useSettings.setState({ volume: v / 100 })}
            onCommit={() => sound.ui('click')}
          />
        </div>
      </section>
      <section>
        <Label>{strings.graphicsLabel}</Label>
        <Segmented
          compact
          label={strings.graphicsLabel}
          value={settings.quality}
          onChange={(quality) => useSettings.setState({ quality })}
          options={QUALITY_SETTINGS.map((q) => ({
            value: q,
            label: strings.qualities[q],
            testId: `quality-${q}`,
          }))}
        />
        <p className="mt-2 text-small text-ink-soft">{strings.qualityHint}</p>
      </section>
    </Dialog>
  );
}
