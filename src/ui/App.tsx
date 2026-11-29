import { AnimatePresence, MotionConfig } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { controller } from '../app/controller.ts';
import { installDebug } from '../app/debug.ts';
import { playerColors, world } from '../app/palette.ts';
import { loadSettings, type Settings, SPEED_FACTOR, useSettings } from '../app/settings.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { music } from '../audio/music.ts';
import { sound } from '../audio/sound.ts';
import { deviceTier } from '../render/quality.ts';
import { BoardRenderer } from '../render/renderer.ts';
import { AiLab } from './AiLab.tsx';
import { nextCell } from './boardKeys.ts';
import { Hud } from './Hud.tsx';
import { LessonPanel } from './LessonPanel.tsx';
import { MapBrowser } from './MapBrowser.tsx';
import { useInsets } from './occupy.ts';
import { PauseDialog } from './PauseDialog.tsx';
import { Report } from './report/Report.tsx';
import { Screen } from './Screen.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { SetupScreen } from './SetupScreen.tsx';
import { Summary } from './Summary.tsx';
import { TitleScreen } from './TitleScreen.tsx';
import { TrainingScreen } from './TrainingScreen.tsx';

/** The events that may start the audio: the ones browsers count as a user gesture. */
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<BoardRenderer | null>(null);
  const [failed, setFailed] = useState(false);
  const screen = useHud((s) => s.screen);
  const phase = useHud((s) => s.phase);
  const reduced = useSettings((s) => s.reducedMotion);
  const reportOpen = useHud((s) => s.reportOpen);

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
        // The bots playing behind the title make no sound: the music plays there. A training
        // match watched fast makes none either.
        onCue: (cue) => {
          if (useHud.getState().screen !== 'title' && !controller.watchQuiet) sound.cue(cue);
        },
      });
    } catch {
      setFailed(true);
      return;
    }
    rendererRef.current = renderer;
    controller.attach(renderer);
    renderer.setInsets(useInsets.getState(), true);
    const unsubscribe = useInsets.subscribe((insets) => renderer.setInsets(insets));
    // Settings: applied now, and again whenever they change.
    const apply = (s: Settings, prev?: Settings) => {
      if (!prev || s.speed !== prev.speed) controller.setSpeed(SPEED_FACTOR[s.speed]);
      renderer.setReducedMotion(s.reducedMotion);
      sound.setVolume(s.volume);
      sound.setMuted(s.muted);
      music.setVolume(s.musicVolume);
      music.setMuted(s.muted);
      if (prev && s.quality !== prev.quality) {
        if (s.quality === 'auto') renderer.setQuality(deviceTier(), false);
        else renderer.setQuality(s.quality);
      }
    };
    apply(useSettings.getState());
    const unsubscribeSettings = useSettings.subscribe(apply);
    void loadSettings().then(() => {
      const q = useSettings.getState().quality;
      if (q !== 'auto') renderer.setQuality(q);
    });
    // Browsers keep audio silent until the first gesture; the music starts with it.
    // A finger's pointerdown is no gesture for that (the HTML spec and WebKit
    // count its pointerup, touchend and click), so on an iPhone or iPad a tap
    // starts the audio only through those; a mouse's pointerdown and a key do.
    const unlock = () => {
      sound.unlock();
      music.start(sound.context);
    };
    for (const type of UNLOCK_EVENTS) window.addEventListener(type, unlock);
    if (!controller.match) controller.showTitle();
    if (import.meta.env.DEV) installDebug(() => renderer);
    return () => {
      unsubscribe();
      unsubscribeSettings();
      for (const type of UNLOCK_EVENTS) window.removeEventListener(type, unlock);
      controller.detach();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Escape pauses a match in progress (and the dialog's own Escape resumes it).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const s = useHud.getState();
      if (e.key !== 'Escape' || s.screen !== 'match' || s.phase !== 'playing') return;
      if (s.paused || s.settingsOpen || s.reportOpen) return;
      e.preventDefault();
      controller.pause();
    };
    // Capture: this runs before a dialog's own Escape, so the Escape that closes the pause
    // menu does not open it again.
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const onBoard = screen === 'match' || screen === 'lesson';

  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <main className="relative h-full w-full" data-reduced-motion={reduced || undefined}>
        {/* biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: the board is a keyboard-operated widget of its own (arrow keys, Enter) */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 block h-full w-full"
          data-testid="board"
          tabIndex={onBoard ? 0 : -1}
          role="application"
          aria-label={strings.boardLabel}
          aria-description={strings.boardHelp}
          onFocus={() => {
            const r = rendererRef.current;
            if (!r || !onBoard) return;
            if (r.pointerMarks.cursor < 0) r.setCursor(nextCell(r.cellScreenPoints(), -1, 0, 0));
          }}
          onBlur={() => rendererRef.current?.setCursor(-1)}
          onKeyDown={(e) => {
            const r = rendererRef.current;
            if (!r || !onBoard) return;
            const dirs: Record<string, [number, number]> = {
              ArrowUp: [0, -1],
              ArrowDown: [0, 1],
              ArrowLeft: [-1, 0],
              ArrowRight: [1, 0],
            };
            const d = dirs[e.key];
            const at = r.pointerMarks.cursor;
            if (d) {
              e.preventDefault();
              r.setCursor(nextCell(r.cellScreenPoints(), at, d[0], d[1]));
            } else if ((e.key === 'Enter' || e.key === ' ') && at >= 0) {
              e.preventDefault();
              void controller.play(at).then(() => r.setCursor(r.pointerMarks.cursor));
            }
          }}
        />
        {/* The board's count labels are page elements: they go with the HUD under the report. */}
        <div
          ref={labelsRef}
          className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-200 ${reportOpen ? 'opacity-0' : ''}`}
        />
        {failed && (
          <div className="absolute inset-0 grid place-items-center p-8 text-center text-ink-soft">
            {strings.webglMissing}
          </div>
        )}
        {/* Every screen but the title, which shows the name large, has the game's name as its
            level-one heading, for screen readers. */}
        {screen !== 'title' && <h1 className="sr-only">{strings.gameTitle}</h1>}
        <AnimatePresence mode="wait">
          {screen === 'title' && <TitleScreen key="title" />}
          {screen === 'setup' && <SetupScreen key="setup" />}
          {screen === 'maps' && <MapBrowser key="maps" />}
          {screen === 'lab' && <AiLab key="lab" />}
          {screen === 'training' && <TrainingScreen key="training" />}
          {screen === 'match' && (
            <Screen key="match" testId="match-screen">
              {/* Faded out under the match report, but kept mounted. */}
              <div
                data-testid="match-hud"
                aria-hidden={reportOpen || undefined}
                className={`absolute inset-0 transition-opacity duration-200 ${reportOpen ? 'opacity-0' : ''}`}
              >
                <Hud />
                {phase === 'over' && <Summary />}
              </div>
            </Screen>
          )}
          {screen === 'lesson' && (
            <Screen key="lesson" testId="lesson-screen">
              <Hud lesson />
              <LessonPanel />
            </Screen>
          )}
        </AnimatePresence>
        <Report />
        <PauseDialog />
        <SettingsDialog />
      </main>
    </MotionConfig>
  );
}
