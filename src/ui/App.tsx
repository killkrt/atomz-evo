import { useEffect, useRef, useState } from 'react';
import { controller } from '../app/controller.ts';
import { installDebug } from '../app/debug.ts';
import { greybox, playerColors } from '../app/palette.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { GreyboxRenderer } from '../render/greybox.ts';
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
    let renderer: GreyboxRenderer;
    try {
      renderer = new GreyboxRenderer({
        canvas,
        labelLayer,
        colors: { players: playerColors, ...greybox },
        onCellTap: (cell) => void controller.play(cell),
        isPlayable: (cell) => controller.isPlayable(cell),
        spellLabels: strings.spellLabels,
      });
    } catch {
      setFailed(true);
      return;
    }
    controller.attach(renderer);
    renderer.setInsets(useInsets.getState(), true);
    const unsubscribe = useInsets.subscribe((insets) => renderer.setInsets(insets));
    if (!controller.match) controller.preview(useHud.getState().setup);
    if (import.meta.env.DEV) installDebug(() => renderer);
    return () => {
      unsubscribe();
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
