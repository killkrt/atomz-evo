import { useCallback, useEffect, useRef, useState } from 'react';
import type { Profile } from '../ai/profile.ts';
import {
  type AiSummary,
  aiFile,
  askPersistentStorage,
  createAi,
  deleteAi,
  exportName,
  importAi,
  listAis,
  readAiFile,
  renameAi,
} from '../app/ais.ts';
import { controller } from '../app/controller.ts';
import { strings } from '../app/strings.ts';
import { training } from '../app/training.ts';
import { Button } from './kit/Button.tsx';
import { Dialog } from './kit/Dialog.tsx';
import { Icon } from './kit/Icon.tsx';
import { Toast } from './kit/Toast.tsx';
import { Screen } from './Screen.tsx';
import { SidePanel } from './SidePanel.tsx';

/** Hands the browser a file to save. */
function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens an AI on the training screen. */
export async function openTraining(id: string): Promise<void> {
  if (await training.open(id)) controller.showTraining();
}

type Editing =
  | { kind: 'create' }
  | { kind: 'rename'; ai: AiSummary }
  | { kind: 'delete'; ai: AiSummary }
  | { kind: 'clash'; profile: Profile }
  | null;

/**
 * The AI lab: the player's AIs, each with its strength, matches, time trained
 * and steps; create, rename, delete, export and import; and the way into
 * training.
 */
export function AiLab() {
  const [ais, setAis] = useState<AiSummary[] | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = useCallback(async () => setAis(await listAis()), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const say = (text: string) => setToast({ text, id: Date.now() });

  const onImport = async (file: File) => {
    try {
      const { profile, clash } = await readAiFile(await file.text());
      if (clash) {
        setEditing({ kind: 'clash', profile });
        return;
      }
      const p = await importAi(profile, 'keep');
      await refresh();
      say(strings.imported(p.name));
    } catch {
      say(strings.importFailed);
    }
  };

  return (
    <Screen testId="lab-screen">
      <SidePanel
        labelledBy="lab-heading"
        testId="lab"
        header={
          <>
            <Button
              icon
              variant="quiet"
              aria-label={strings.back}
              data-testid="back"
              className="-ml-2"
              onClick={() => controller.showTitle()}
            >
              <Icon name="back" />
            </Button>
            <h2 id="lab-heading" className="text-title font-bold tracking-tight">
              {strings.labHeading}
            </h2>
          </>
        }
        footer={
          <div className="flex gap-2">
            <Button
              variant="primary"
              className="flex-1"
              data-testid="new-ai"
              onClick={() => setEditing({ kind: 'create' })}
            >
              <Icon name="plus" />
              {strings.newAi}
            </Button>
            <Button data-testid="import-ai" onClick={() => fileRef.current?.click()}>
              <Icon name="upload" />
              {strings.importAi}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              data-testid="import-file"
              aria-label={strings.importAi}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onImport(f);
              }}
            />
          </div>
        }
      >
        <p className="mb-4 text-body text-pretty text-ink-soft">{strings.labIntro}</p>
        {ais && ais.length === 0 && (
          <p
            className="rounded-card bg-surface/70 p-4 text-body text-ink-soft ring-1 ring-line"
            data-testid="no-ais"
          >
            {strings.noAis}
          </p>
        )}
        <ul className="grid gap-2" aria-label={strings.yourAis}>
          {ais?.map((a) => (
            <li
              key={a.id}
              data-testid={`ai-${a.id}`}
              className="rounded-card bg-surface/70 p-3 ring-1 ring-line"
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lead font-semibold" data-testid="ai-name">
                    {a.name}
                  </p>
                  <p className="text-small text-ink-soft">
                    {a.rating === null ? strings.untrained : strings.rating(a.rating)}
                    {' · '}
                    {strings.aiCard(a.matches, a.seconds)}
                  </p>
                  <p className="text-small text-ink-soft" data-testid="ai-steps">
                    {strings.stepsKept(a.steps.map((s) => s.number))}
                  </p>
                </div>
                <Button
                  variant="primary"
                  data-testid="train"
                  onClick={() => {
                    void askPersistentStorage();
                    void openTraining(a.id);
                  }}
                >
                  {strings.trainAi}
                </Button>
              </div>
              <fieldset
                className="mt-2 flex flex-wrap gap-1 border-0 p-0"
                aria-label={strings.aiMenu(a.name)}
              >
                <Button
                  variant="quiet"
                  data-testid="rename"
                  onClick={() => setEditing({ kind: 'rename', ai: a })}
                >
                  {strings.renameAi}
                </Button>
                <Button
                  variant="quiet"
                  data-testid="export"
                  onClick={async () => {
                    const text = await aiFile(a.id);
                    if (!text) return;
                    download(exportName(a), text);
                    say(strings.exported(a.name));
                  }}
                >
                  {strings.exportAi}
                </Button>
                <Button
                  variant="quiet"
                  data-testid="delete"
                  onClick={() => setEditing({ kind: 'delete', ai: a })}
                >
                  {strings.deleteAi}
                </Button>
              </fieldset>
            </li>
          ))}
        </ul>
      </SidePanel>

      <NameDialog
        open={editing?.kind === 'create' || editing?.kind === 'rename'}
        title={editing?.kind === 'rename' ? strings.renameHeading : strings.newAi}
        initial={editing?.kind === 'rename' ? editing.ai.name : ''}
        action={editing?.kind === 'rename' ? strings.save : strings.create}
        onClose={() => setEditing(null)}
        onDone={async (name) => {
          const e = editing;
          setEditing(null);
          if (e?.kind === 'rename') {
            const renamed = await renameAi(e.ai.id, name);
            if (renamed) training.rename(renamed.id, renamed.name);
          } else {
            void askPersistentStorage();
            await createAi(name);
          }
          await refresh();
        }}
      />

      <Dialog
        open={editing?.kind === 'delete'}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing?.kind === 'delete' ? strings.deleteHeading(editing.ai.name) : ''}
        description={strings.deleteBody}
        testId="delete-dialog"
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setEditing(null)}>{strings.cancel}</Button>
          <Button
            variant="primary"
            data-autofocus
            data-testid="confirm-delete"
            onClick={async () => {
              const e = editing;
              setEditing(null);
              if (e?.kind !== 'delete') return;
              if (training.current?.id === e.ai.id) await training.close();
              await deleteAi(e.ai.id);
              await refresh();
            }}
          >
            {strings.deleteAi}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={editing?.kind === 'clash'}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing?.kind === 'clash' ? strings.importClashHeading(editing.profile.name) : ''}
        description={strings.importClashBody}
        testId="clash-dialog"
      >
        <div className="flex flex-wrap justify-end gap-2">
          {(['replace', 'keep'] as const).map((how) => (
            <Button
              key={how}
              variant={how === 'keep' ? 'primary' : 'secondary'}
              data-testid={`import-${how}`}
              {...(how === 'keep' ? { 'data-autofocus': true } : {})}
              onClick={async () => {
                const e = editing;
                setEditing(null);
                if (e?.kind !== 'clash') return;
                if (how === 'replace' && training.current?.id === e.profile.id)
                  await training.close();
                const p = await importAi(e.profile, how);
                await refresh();
                say(strings.imported(p.name));
              }}
            >
              {how === 'replace' ? strings.replace : strings.keepBoth}
            </Button>
          ))}
        </div>
      </Dialog>
      <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center lg:right-[540px]">
        <Toast text={toast?.text ?? null} id={toast?.id ?? 0} testId="lab-toast" />
      </div>
    </Screen>
  );
}

function NameDialog({
  open,
  title,
  initial,
  action,
  onClose,
  onDone,
}: {
  open: boolean;
  title: string;
  initial: string;
  action: string;
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  useEffect(() => {
    if (open) setName(initial);
  }, [open, initial]);
  const ok = name.trim().length > 0;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={title} testId="name-dialog">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onDone(name.trim());
        }}
      >
        <label className="mb-1.5 block text-small font-medium" htmlFor="ai-name">
          {strings.aiName}
        </label>
        <input
          id="ai-name"
          data-autofocus
          data-testid="ai-name-input"
          maxLength={40}
          value={name}
          placeholder={strings.aiNamePlaceholder}
          onChange={(e) => setName(e.target.value)}
          className="mb-5 h-11 w-full rounded-control bg-surface px-3 text-body ring-1 ring-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{strings.cancel}</Button>
          <Button variant="primary" type="submit" disabled={!ok} data-testid="name-done">
            {action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
