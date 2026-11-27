import { controller } from '../app/controller.ts';
import { useHud } from '../app/store.ts';
import { strings } from '../app/strings.ts';
import { Button } from './kit/Button.tsx';
import { Dialog } from './kit/Dialog.tsx';
import { Icon } from './kit/Icon.tsx';

/** The pause menu: the match waits, timers included, until it is resumed. */
export function PauseDialog() {
  const paused = useHud((s) => s.paused);
  const settingsOpen = useHud((s) => s.settingsOpen);
  return (
    <Dialog
      open={paused && !settingsOpen}
      onOpenChange={(open) => {
        if (!open) controller.unpause();
      }}
      title={strings.paused}
      description={strings.quitHint}
      testId="pause-menu"
      width={380}
    >
      <div className="flex flex-col gap-2.5">
        <Button
          variant="primary"
          size="lg"
          data-testid="resume"
          data-autofocus
          onClick={() => controller.unpause()}
        >
          <Icon name="play" />
          {strings.resume}
        </Button>
        <Button size="lg" data-testid="restart" onClick={() => controller.restart()}>
          <Icon name="restart" />
          {strings.restart}
        </Button>
        <Button
          size="lg"
          data-testid="pause-settings"
          onClick={() => useHud.setState({ settingsOpen: true })}
        >
          <Icon name="settings" />
          {strings.settings}
        </Button>
        <Button variant="quiet" size="lg" data-testid="quit" onClick={() => controller.quit()}>
          <Icon name="home" />
          {strings.quitToMenu}
        </Button>
      </div>
    </Dialog>
  );
}
