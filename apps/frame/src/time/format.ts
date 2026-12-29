import { dayOf, frameFormats } from '@visor/frame-shared/devices/format';

export const dateText = (date: Date) => frameFormats().longDate.format(date);

const shortDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

export const shortDateText = (date: Date) => shortDate.format(date);

export const weekdayText = (date: Date) => frameFormats().weekday.format(date);

export const localDateKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0'))
    .join('-');

export const dayKeyText = (key: string) => dateText(dayOf(key));
