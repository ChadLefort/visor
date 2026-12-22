import { ownKey } from '../object-keys';

export type GreetingTemplate = {
  named: string;
  plain: string;
};

export const GREETINGS = {
  hours: {
    earlyMorning: 5,
    morning: 7,
    afternoon: 12,
    evening: 17,
  },
  thresholds: {
    casual: 0.55,
    mascot: 0.75,
  },
  timeOfDay: {
    earlyMorning: [
      { named: 'Early start, {name}', plain: 'Early start' },
      { named: 'Up early, {name}', plain: 'Up early' },
      { named: 'Morning, {name}', plain: 'Good morning' },
    ],
    morning: [{ named: 'Morning, {name}', plain: 'Good morning' }],
    afternoon: [{ named: 'Afternoon, {name}', plain: 'Good afternoon' }],
    evening: [{ named: 'Evening, {name}', plain: 'Good evening' }],
    lateNight: [
      { named: 'Late one, {name}', plain: 'Late night' },
      { named: 'Still up, {name}?', plain: 'Still up?' },
      { named: 'Night owl, {name}', plain: 'Night owl' },
    ],
  },
  casual: [
    { named: 'Hey, {name}', plain: 'Hey there' },
    { named: 'Welcome back, {name}', plain: 'Welcome back' },
    { named: 'Ready when you are', plain: 'Ready when you are' },
  ],
  // Keyed by Date.getDay() (0 = Sunday .. 6 = Saturday).
  weekdays: {
    '0': [
      { named: 'Easy weekend, {name}', plain: 'Easy weekend' },
      { named: 'Weekend mode, {name}', plain: 'Weekend mode' },
      { named: 'Slow Sunday, {name}', plain: 'Slow Sunday' },
    ],
    '1': [
      { named: 'Fresh week, {name}', plain: 'Fresh week' },
      { named: 'Happy Monday, {name}', plain: 'Happy Monday' },
    ],
    '3': [{ named: 'Halfway there, {name}', plain: 'Halfway there' }],
    '5': [{ named: 'Happy Friday, {name}', plain: 'Happy Friday' }],
    '6': [
      { named: 'Easy weekend, {name}', plain: 'Easy weekend' },
      { named: 'Weekend mode, {name}', plain: 'Weekend mode' },
    ],
  },
  mascot: [
    { named: 'Core online, {name}.', plain: 'Core online.' },
    { named: 'Standing by, {name}.', plain: 'Standing by.' },
    { named: 'Back at it, {name}?', plain: 'Back at it?' },
  ],
} as const;

export type TimeSlot = keyof typeof GREETINGS.timeOfDay;

export const timeSlot = (hour: number): TimeSlot => {
  const { earlyMorning, morning, afternoon, evening } = GREETINGS.hours;

  if (hour < earlyMorning) return 'lateNight';

  if (hour < morning) return 'earlyMorning';

  if (hour < afternoon) return 'morning';

  return hour < evening ? 'afternoon' : 'evening';
};

const weekdayTemplates = (weekday: number): readonly GreetingTemplate[] => {
  const key = ownKey(GREETINGS.weekdays, String(weekday));

  return key ? GREETINGS.weekdays[key] : [];
};

export const pickAt = <Option>(options: readonly Option[], fraction: number) => {
  const index = Math.min(options.length - 1, Math.max(0, Math.floor(fraction * options.length)));

  return options[index] ?? options[0];
};

export const clampRoll = (roll: number) => (roll < 0 ? 0 : roll >= 1 ? 1 - Number.EPSILON : roll);

export type GreetingInput = {
  hour: number;
  weekday: number;
  name?: string | null;
  roll?: number;
};

const pickTemplate = (hour: number, weekday: number, roll: number) => {
  const r = clampRoll(roll);
  const { casual, mascot } = GREETINGS.thresholds;

  if (r < casual) {
    return pickAt<GreetingTemplate>(GREETINGS.timeOfDay[timeSlot(hour)], r / casual);
  }

  if (r < mascot) {
    const pool = [...GREETINGS.casual, ...weekdayTemplates(weekday)];

    return pickAt(pool, (r - casual) / (mascot - casual));
  }

  return pickAt(GREETINGS.mascot, (r - mascot) / (1 - mascot));
};

export const greeting = ({ hour, weekday, name, roll = Math.random() }: GreetingInput) => {
  const template = pickTemplate(hour, weekday, roll);
  const first = name?.trim().split(/\s+/)[0];

  if (!template) return first ? `Hello, ${first}` : 'Hello';

  return first ? template.named.replace('{name}', first) : template.plain;
};
