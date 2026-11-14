import {
  CALENDAR_ICONS,
  type CalendarColor,
  type CalendarIcon,
  type CalendarStyle,
} from '@visor/shared/calendar-sources';
import {
  Briefcase,
  Cake,
  CalendarDays,
  Church,
  GraduationCap,
  type LucideIcon,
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
import type { CSSProperties } from 'react';

type IconEntry = { icon: LucideIcon; label: string; words: readonly string[] };

/** Each icon a calendar can take, its name in the picker, and the words in a name that choose it. */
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

// A word as written, or without a simple plural's s or es.
const iconForWord = (word: string) =>
  ICON_WORDS.get(word) ??
  (word.endsWith('s') ? ICON_WORDS.get(word.slice(0, -1)) : undefined) ??
  (word.endsWith('es') ? ICON_WORDS.get(word.slice(0, -2)) : undefined);

/** The icon a calendar's name suggests, by its first whole word that names one, else the calendar. */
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
  rose: 'color-mix(in srgb, var(--red) 55%, var(--purple))',
  purple: 'var(--purple)',
  blue: 'var(--blue)',
  yellow: 'var(--yellow)',
  teal: 'var(--teal)',
};

export const colorValue = (color: CalendarColor) => COLOR_VALUES[color];

// The colors Visor picks from, leaving out its own kinds' blue events, yellow to-dos, purple wakes
// and teal agent runs, so a calendar can't pass for one. The owner can still choose any swatch.
const PICKED_COLORS = [
  'orange',
  'green',
  'cyan',
  'rose',
] as const satisfies readonly CalendarColor[];

/** The theme color a key picks, the same on every load and device. */
export const hashedColor = (key: string): CalendarColor => {
  let hash = 0;

  for (const char of key) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) >>> 0;

  return PICKED_COLORS[hash % PICKED_COLORS.length] ?? 'orange';
};

export type CalendarLook = { color: string; icon: CalendarIcon };

type StyledCalendar = { key: string; name: string; color?: string; style?: CalendarStyle };

/** Makes a color from another calendar, like Google's, read on a theme as its own colors do. */
export type Readable = (color: string) => string;

/**
 * The owner's choice first, then the color its own source gives it, made readable on the theme on
 * screen, then ones picked for it.
 */
export const calendarLook = (
  { key, name, color, style }: StyledCalendar,
  readable: Readable,
): CalendarLook => ({
  color: style?.color
    ? colorValue(style.color)
    : color
      ? readable(color)
      : colorValue(hashedColor(key)),
  icon: style?.icon ?? inferredIcon(name),
});

/** Sets an element's kind color, which its tint, dot and icon draw from. */
export const lookStyle = (look: CalendarLook): CSSProperties & { '--calendar-kind': string } => ({
  '--calendar-kind': look.color,
});
