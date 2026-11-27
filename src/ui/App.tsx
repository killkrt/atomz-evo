import { useEffect, useRef, useState } from 'react';
import { controller } from '../app/controller.ts';
import { installDebug } from '../app/debug.ts';
import { playerColors, world } from '../app/palette.ts';
import { loadSettings, SPEED_FACTOR, useSettings } from '../app/settings.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { sound } from '../audio/sound.ts';
import { BoardRenderer } from '../render/renderer.ts';
import { Hud } from './Hud.tsx';
import { useInsets } from './occupy.ts';
import { SetupPanel } from './SetupPanel.tsx';
import { VictoryPanel } from './VictoryPanel.tsx';

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const phase = useHud((s) => s.phase);

  useEffect(() => {
    const canvas = canvasRef.current;
    const labelLayer = labelsRef.current;
    if (!canvas || !labelLayer) return;
    let renderer: BoardRenderer;
    try {
      renderer = new BoardRenderer({
        canvas,
        labelLayer,
        palette: world,
        players: playerColors,
        onCellTap: (cell) => void controller.play(cell),
        isPlayable: (cell) => controller.isPlayable(cell),
        spellLabels: strings.spellLabels,
        onCue: (cue) => sound.cue(cue),
      });
    } catch {
      setFailed(true);
      return;
    }
    controller.attach(renderer);
    renderer.setInsets(useInsets.getState(), true);
    const unsubscribe = useInsets.subscribe((insets) => renderer.setInsets(insets));
    // Settings: applied now, and again whenever they change.
    const apply = (s: ReturnType<typeof useSettings.getState>, prev?: typeof s) => {
      if (!prev || s.speed !== prev.speed) controller.setSpeed(SPEED_FACTOR[s.speed]);
      renderer.setReducedMotion(s.reducedMotion);
      sound.setVolume(s.volume);
      sound.setMuted(s.muted);
    };
    apply(useSettings.getState());
    const unsubscribeSettings = useSettings.subscribe(apply);
    void loadSettings();
    // Browsers keep audio silent until the first gesture.
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    if (!controller.match) controller.preview(useHud.getState().setup);
    if (import.meta.env.DEV) installDebug(() => renderer);
    return () => {
      unsubscribe();
      unsubscribeSettings();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      controller.detach();
      renderer.dispose();
    };
  }, []);

  return (
    <div className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 block h-full w-full"
        data-testid="board"
      />
      <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden" />
      {failed && (
        <div className="absolute inset-0 grid place-items-center p-8 text-center text-ink-soft">
          {strings.webglMissing}
        </div>
      )}
      {phase !== 'setup' && <Hud />}
      {phase === 'setup' && <SetupPanel />}
      {phase === 'over' && <VictoryPanel />}
    </div>
  );
}
