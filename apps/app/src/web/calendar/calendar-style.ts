import { calendarMark } from '@visor/shared/calendar/calendar-icons';
import { ROSE_RED_SHARE } from '@visor/shared/calendar/calendar-sources';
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

type IconEntry = { icon: LucideIcon; label: string };

export const CALENDAR_ICON_TABLE = {
  calendar: { icon: CalendarDays, label: 'Calendar' },
  cake: { icon: Cake, label: 'Birthdays' },
  trash: { icon: Trash2, label: 'Garbage' },
  recycle: { icon: Recycle, label: 'Recycling' },
  party: { icon: PartyPopper, label: 'Holidays' },
  users: { icon: Users, label: 'Family' },
  user: { icon: User, label: 'Personal' },
  briefcase: { icon: Briefcase, label: 'Work' },
  school: { icon: GraduationCap, label: 'School' },
  trophy: { icon: Trophy, label: 'Sports' },
  plane: { icon: Plane, label: 'Travel' },
  health: { icon: Stethoscope, label: 'Health' },
  pet: { icon: PawPrint, label: 'Pets' },
  receipt: { icon: Receipt, label: 'Bills' },
  church: { icon: Church, label: 'Church' },
} as const satisfies Record<CalendarIcon, IconEntry>;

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
  const { icon, color } = calendarMark(calendar);

  return { color: 'named' in color ? colorValue(color.named) : readable(color.source), icon };
};

const kindColor = (color: string): CSSProperties & { '--calendar-kind': string } => ({
  '--calendar-kind': color,
});

export const lookStyle = (look: CalendarLook) => kindColor(look.color);

const isPlanned = (kind: string): kind is keyof typeof PLANNED_KINDS =>
  Object.hasOwn(PLANNED_KINDS, kind);

export const kindStyle = (kind: string) =>
  isPlanned(kind) ? kindColor(colorValue(PLANNED_KINDS[kind].color)) : undefined;
