import { CALENDAR_ICONS, calendarColor } from './calendar-sources';
import type { CalendarIcon, CalendarMark, CalendarStyle } from './calendar-sources';

export const CALENDAR_ICON_WORDS: Record<CalendarIcon, readonly string[]> = {
  calendar: [],
  cake: ['birthday'],
  trash: ['garbage', 'trash', 'bin'],
  recycle: ['recycling'],
  party: ['holiday'],
  users: ['family', 'parent', 'kid'],
  user: ['personal', 'me'],
  briefcase: ['work', 'job', 'office'],
  school: ['school', 'class'],
  trophy: ['sport', 'game'],
  plane: ['travel', 'trip', 'flight'],
  health: ['doctor', 'medical', 'health'],
  pet: ['pet', 'dog', 'cat'],
  receipt: ['bill', 'payment'],
  church: ['church'],
};

const ICON_WORDS = new Map<string, CalendarIcon>(
  CALENDAR_ICONS.flatMap((icon) => CALENDAR_ICON_WORDS[icon].map((word) => [word, icon] as const)),
);

const iconForWord = (word: string) =>
  ICON_WORDS.get(word) ??
  (word.endsWith('s') ? ICON_WORDS.get(word.slice(0, -1)) : undefined) ??
  (word.endsWith('es') ? ICON_WORDS.get(word.slice(0, -2)) : undefined);

const inferredIcon = (name: string): CalendarIcon => {
  for (const word of name.toLowerCase().split(/[^a-z]+/)) {
    const icon = word ? iconForWord(word) : undefined;

    if (icon) return icon;
  }

  return 'calendar';
};

type MarkedCalendar = { key: string; name: string; color?: string; style?: CalendarStyle };

export const calendarMark = (calendar: MarkedCalendar): CalendarMark => ({
  icon: calendar.style?.icon ?? inferredIcon(calendar.name),
  color: calendarColor(calendar),
});
