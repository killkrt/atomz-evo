import {
  ArrowLeft,
  ChartLine,
  Check,
  ChevronRight,
  FastForward,
  House,
  LayoutDashboard,
  type LucideIcon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SPELLS, type SpellKind } from '../../engine/index.ts';
import { spellIconUrl } from '../../render/spellTokens.ts';

const icons = {
  back: ArrowLeft,
  chart: ChartLine,
  check: Check,
  close: X,
  forward: ChevronRight,
  fastForward: FastForward,
  home: House,
  report: LayoutDashboard,
  pause: Pause,
  play: Play,
  plus: Plus,
  restart: RotateCcw,
  shuffle: Shuffle,
  skip: SkipForward,
  settings: SlidersHorizontal,
  sound: Volume2,
  soundOff: VolumeX,
  lesson: Sparkles,
  upload: Upload,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof icons;

/** A line icon of the interface (Lucide). Decorative: the control it sits in carries the name. */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const Glyph = icons[name];
  return <Glyph aria-hidden="true" size={size} strokeWidth={2.1} absoluteStrokeWidth />;
}

/** The token of a spell, the same picture as on the board. */
export function SpellIcon({ spell, size = 28 }: { spell: SpellKind; size?: number }) {
  return (
    <img
      src={spellIconUrl(spell)}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      className="shrink-0"
      data-spell={SPELLS.includes(spell) ? spell : undefined}
    />
  );
}
