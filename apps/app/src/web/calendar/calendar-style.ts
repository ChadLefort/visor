import {
  CALENDAR_ICONS,
  calendarColor,
  ROSE_RED_SHARE,
} from '@visor/shared/calendar/calendar-sources';
import type {
  CalendarColor,
  CalendarIcon,
  CalendarStyle,
} from '@visor/shared/calendar/calendar-sources';
import { PLANNED_KINDS } from '@visor/shared/calendar/planned';
import {
  Briefcase,
  Cake,
  CalendarDays,
  Church,
  GraduationCap,
  PartyPopper,
  PawPrint,
  Plane,
  Receipt,
  Recycle,
  Stethoscope,
  Trash2,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CSSProperties } from 'react';

type IconEntry = { icon: LucideIcon; label: string; words: readonly string[] };

export const CALENDAR_ICON_TABLE = {
  calendar: { icon: CalendarDays, label: 'Calendar', words: [] },
  cake: { icon: Cake, label: 'Birthdays', words: ['birthday'] },
  trash: { icon: Trash2, label: 'Garbage', words: ['garbage', 'trash', 'bin'] },
  recycle: { icon: Recycle, label: 'Recycling', words: ['recycling'] },
  party: { icon: PartyPopper, label: 'Holidays', words: ['holiday'] },
  users: { icon: Users, label: 'Family', words: ['family', 'parent', 'kid'] },
  user: { icon: User, label: 'Personal', words: ['personal', 'me'] },
  briefcase: { icon: Briefcase, label: 'Work', words: ['work', 'job', 'office'] },
  school: { icon: GraduationCap, label: 'School', words: ['school', 'class'] },
  trophy: { icon: Trophy, label: 'Sports', words: ['sport', 'game'] },
  plane: { icon: Plane, label: 'Travel', words: ['travel', 'trip', 'flight'] },
  health: { icon: Stethoscope, label: 'Health', words: ['doctor', 'medical', 'health'] },
  pet: { icon: PawPrint, label: 'Pets', words: ['pet', 'dog', 'cat'] },
  receipt: { icon: Receipt, label: 'Bills', words: ['bill', 'payment'] },
  church: { icon: Church, label: 'Church', words: ['church'] },
} as const satisfies Record<CalendarIcon, IconEntry>;

const ICON_WORDS = new Map<string, CalendarIcon>(
  CALENDAR_ICONS.flatMap((icon) =>
    CALENDAR_ICON_TABLE[icon].words.map((word) => [word, icon] as const),
  ),
);

const iconForWord = (word: string) =>
  ICON_WORDS.get(word) ??
  (word.endsWith('s') ? ICON_WORDS.get(word.slice(0, -1)) : undefined) ??
  (word.endsWith('es') ? ICON_WORDS.get(word.slice(0, -2)) : undefined);

export const inferredIcon = (name: string): CalendarIcon => {
  for (const word of name.toLowerCase().split(/[^a-z]+/)) {
    const icon = word ? iconForWord(word) : undefined;

    if (icon) return icon;
  }

  return 'calendar';
};

const COLOR_VALUES: Record<CalendarColor, string> = {
  orange: 'var(--orange)',
  green: 'var(--green)',
  cyan: 'var(--cyan)',
  rose: `color-mix(in srgb, var(--red) ${ROSE_RED_SHARE * 100}%, var(--purple))`,
  purple: 'var(--purple)',
  blue: 'var(--blue)',
  yellow: 'var(--yellow)',
  teal: 'var(--teal)',
};

export const colorValue = (color: CalendarColor) => COLOR_VALUES[color];

export type CalendarLook = { color: string; icon: CalendarIcon };

type StyledCalendar = { key: string; name: string; color?: string; style?: CalendarStyle };

export type Readable = (color: string) => string;

export const calendarLook = (calendar: StyledCalendar, readable: Readable): CalendarLook => {
  const picked = calendarColor(calendar);

  return {
    color: 'named' in picked ? colorValue(picked.named) : readable(picked.source),
    icon: calendar.style?.icon ?? inferredIcon(calendar.name),
  };
};

const kindColor = (color: string): CSSProperties & { '--calendar-kind': string } => ({
  '--calendar-kind': color,
});

export const lookStyle = (look: CalendarLook) => kindColor(look.color);

const isPlanned = (kind: string): kind is keyof typeof PLANNED_KINDS =>
  Object.hasOwn(PLANNED_KINDS, kind);

export const kindStyle = (kind: string) =>
  isPlanned(kind) ? kindColor(colorValue(PLANNED_KINDS[kind].color)) : undefined;
