import {
  type AiSeat,
  aiSeat,
  isLevelSeat,
  LEVEL_SEATS,
  parseAiSeat,
  type SeatKind,
} from '../../app/store.ts';
import { strings } from '../../app/strings.ts';
import type { AiChoices } from '../useAiChoices.ts';
import { PlayerDot } from './PlayerDot.tsx';
import { Segmented } from './Segmented.tsx';

type Group = 'human' | 'bot' | 'ai';

function groupOf(kind: SeatKind): Group {
  if (kind === 'human') return 'human';
  if (kind === 'random' || kind === 'greedy') return 'bot';
  return 'ai';
}

const selectClass =
  'h-11 w-full min-w-0 rounded-control bg-surface px-3 text-body font-medium text-ink ring-1 ring-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/**
 * One seat of the match setup: the player's mark and who plays it, a human, a
 * reference bot, a built-in level or one of the player's AIs at one of its steps,
 * with the strength of the AI shown beside it.
 */
export function SeatCard({
  seat,
  kind,
  choices,
  onChange,
}: {
  seat: number;
  kind: SeatKind;
  choices: AiChoices;
  onChange: (kind: SeatKind) => void;
}) {
  const group = groupOf(kind);
  const ai = parseAiSeat(kind);
  const mine = ai ? choices.ais.find((a) => a.id === ai.id) : undefined;
  const rating = isLevelSeat(kind)
    ? choices.levels[LEVEL_SEATS.indexOf(kind)]
    : mine?.steps.find((s) => s.number === ai?.step)?.rating;
  const setGroup = (g: Group) => {
    if (g === group) return;
    onChange(g === 'human' ? 'human' : g === 'bot' ? 'greedy' : 'level3');
  };
  return (
    <div
      data-testid={`seat-setup-${seat}`}
      className="rounded-card bg-surface/70 p-1.5 pt-2 ring-1 ring-line"
    >
      <div className="mb-1.5 flex items-center gap-2 px-1.5">
        <PlayerDot player={seat} size={16} />
        <span className="text-body font-semibold">{strings.playerName(seat)}</span>
        {rating !== undefined && (
          <span
            className="ml-auto text-small font-medium text-ink-soft"
            data-testid={`seat-${seat}-rating`}
          >
            {strings.rating(rating)}
          </span>
        )}
      </div>
      <Segmented
        compact
        label={strings.seatGroupLabel(seat)}
        value={group}
        onChange={setGroup}
        options={(['human', 'bot', 'ai'] as const).map((g) => ({
          value: g,
          label: strings.seatGroups[g],
          testId: `seat-${seat}-${g}`,
        }))}
      />
      {group === 'bot' && (
        <div className="mt-1.5">
          <Segmented
            compact
            label={strings.botLabel(seat)}
            value={kind as 'random' | 'greedy'}
            onChange={onChange}
            options={(['random', 'greedy'] as const).map((k) => ({
              value: k,
              label: strings.botKinds[k],
              testId: `seat-${seat}-${k}`,
            }))}
          />
        </div>
      )}
      {group === 'ai' && (
        <div className="mt-1.5 grid gap-1.5">
          <select
            aria-label={strings.aiLabel(seat)}
            data-testid={`seat-${seat}-ai-choice`}
            className={selectClass}
            value={ai ? ai.id : kind}
            onChange={(e) => {
              const v = e.target.value;
              if (isLevelSeat(v)) onChange(v);
              else {
                const a = choices.ais.find((x) => x.id === v);
                const latest = a?.steps[a.steps.length - 1];
                if (a && latest) onChange(aiSeat(a.id, latest.number));
              }
            }}
          >
            <optgroup label={strings.levelsGroup}>
              {LEVEL_SEATS.map((l, i) => (
                <option key={l} value={l}>
                  {strings.levelName(i + 1)}
                </option>
              ))}
            </optgroup>
            {choices.ais.some((a) => a.steps.length > 0) && (
              <optgroup label={strings.yourAis}>
                {choices.ais
                  .filter((a) => a.steps.length > 0)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
          {ai && mine && (
            <select
              aria-label={strings.stepLabel(seat)}
              data-testid={`seat-${seat}-step-choice`}
              className={selectClass}
              value={ai.step}
              onChange={(e) => onChange(aiSeat(ai.id, Number(e.target.value)) as AiSeat)}
            >
              {mine.steps.map((s, i) => (
                <option key={s.number} value={s.number}>
                  {i === mine.steps.length - 1
                    ? strings.latestStep(s.number)
                    : strings.stepName(s.number)}
                  {` · ${strings.ratingShort(s.rating)}`}
                </option>
              ))}
            </select>
          )}
          {!choices.ais.some((a) => a.steps.length > 0) && (
            <p className="px-1.5 text-small text-ink-soft">{strings.noAisYet}</p>
          )}
        </div>
      )}
    </div>
  );
}
