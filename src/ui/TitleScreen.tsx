import { useRef } from 'react';
import { controller } from '../app/controller.ts';
import { startLesson } from '../app/lesson.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { appVersion } from '../app/version.ts';
import { Button } from './kit/Button.tsx';
import { Icon } from './kit/Icon.tsx';
import { useOccupy, useWide } from './occupy.ts';
import { Rise, Screen } from './Screen.tsx';
import { SoundButton } from './SoundControls.tsx';

/**
 * The first screen: the name of the game over a reel of moments of play, where
 * to go from here, and the sound controls in the corner.
 */
export function TitleScreen() {
  const saved = useHud((s) => s.saved);
  const headRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const wide = useWide();
  useOccupy(headRef, wide ? 'left' : 'top');
  useOccupy(menuRef, wide ? 'left' : 'bottom');
  return (
    <Screen testId="title-screen">
      <div className="absolute inset-0 flex flex-col items-center justify-between px-6 pt-[9vh] pb-[7vh] lg:items-start lg:justify-center lg:gap-12 lg:px-[clamp(48px,6vw,96px)] lg:py-0">
        <div ref={headRef} className="text-center lg:text-left">
          <Rise>
            <div className="relative inline-block">
              <h1 className="whitespace-nowrap text-display font-extrabold tracking-[-0.045em] text-ink max-sm:text-[min(76px,calc((100vw-48px)/4.8))] max-sm:leading-none">
                {strings.gameTitle}
              </h1>
              <p
                data-testid="version"
                className="version-tag absolute bottom-[calc(100%-10px)] left-1 sm:bottom-auto sm:top-2 sm:left-[calc(100%+10px)]"
              >
                <span aria-hidden="true" className="version-tag-paper">
                  {strings.versionTag(appVersion)}
                </span>
                <span className="sr-only">{strings.versionLabel(appVersion)}</span>
              </p>
            </div>
            <p className="mt-3 text-lead text-ink-soft">{strings.tagline}</p>
          </Rise>
        </div>
        <nav
          ref={menuRef}
          aria-label={strings.mainMenu}
          className="pointer-events-auto flex w-full max-w-[340px] flex-col gap-3"
        >
          <Rise delay={0.06} className="flex flex-col gap-3">
            {saved && (
              <Button
                variant="primary"
                size="lg"
                data-testid="continue"
                className="!h-auto flex-col !items-start !gap-0.5 py-3 text-left"
                onClick={() => void controller.resume()}
              >
                <span className="flex w-full items-center gap-2">
                  {strings.continueMatch}
                  <span className="ml-auto opacity-70">
                    <Icon name="forward" />
                  </span>
                </span>
                <span className="text-small font-medium opacity-75">
                  {strings.continueInfo(saved.islandName, saved.players, saved.turn, saved.mode)}
                </span>
              </Button>
            )}
            <Button
              variant={saved ? 'secondary' : 'primary'}
              size="lg"
              data-testid="new-match"
              className="!justify-start"
              onClick={() => controller.showSetup()}
            >
              {strings.newMatch}
            </Button>
            <Button
              size="lg"
              data-testid="ai-lab"
              className="!justify-start"
              onClick={() => controller.showLab()}
            >
              {strings.aiLab}
            </Button>
            <Button
              size="lg"
              data-testid="how-to-play"
              className="!justify-start"
              onClick={() => startLesson()}
            >
              {strings.howToPlay}
            </Button>
            <Button
              size="lg"
              data-testid="open-settings"
              className="!justify-start"
              onClick={() => useHud.setState({ settingsOpen: true })}
            >
              <Icon name="settings" />
              {strings.settings}
            </Button>
          </Rise>
        </nav>
      </div>
      {/* After the menu, so Tab reaches the menu first. */}
      <div className="pointer-events-auto absolute top-4 right-4 sm:top-5 sm:right-5">
        <Rise delay={0.1} from={-8}>
          <SoundButton />
        </Rise>
      </div>
    </Screen>
  );
}
