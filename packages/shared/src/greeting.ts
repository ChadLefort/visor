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
    lateNight: 22,
  },
  thresholds: {
    casual: 0.55,
    sentinel: 0.75,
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
    { named: 'Good to see you, {name}', plain: 'Good to see you' },
    { named: 'Ready when you are', plain: 'Ready when you are' },
    { named: 'All systems go, {name}', plain: 'All systems go' },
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
    '3': [
      { named: 'Happy hump day, {name}', plain: 'Happy hump day' },
      { named: 'Halfway there, {name}', plain: 'Halfway there' },
    ],
    '5': [
      { named: 'Happy Friday, {name}', plain: 'Happy Friday' },
      { named: 'Almost there, {name}', plain: 'Almost there' },
    ],
    '6': [
      { named: 'Easy weekend, {name}', plain: 'Easy weekend' },
      { named: 'Weekend mode, {name}', plain: 'Weekend mode' },
    ],
  },
  sentinel: [
    { named: 'Oh. It’s you, {name}.', plain: 'Oh. It’s you.' },
    { named: 'Back so soon, {name}?', plain: 'Back so soon?' },
    { named: 'You again, {name}.', plain: 'You again.' },
    { named: 'Ah. There you are.', plain: 'Ah. There you are.' },
    { named: 'Missed me, {name}?', plain: 'Missed me?' },
    { named: 'Optics online, {name}.', plain: 'Optics online.' },
    { named: 'Core online, {name}.', plain: 'Core online.' },
    { named: 'I was just resting.', plain: 'I was just resting.' },
  ],
} as const;

type TimeSlot = keyof typeof GREETINGS.timeOfDay;

type WeekdayKey = keyof typeof GREETINGS.weekdays;

const timeSlot = (hour: number): TimeSlot => {
  const { earlyMorning, morning, afternoon, evening, lateNight } = GREETINGS.hours;

  if (hour < earlyMorning || hour >= lateNight) return 'lateNight';

  if (hour < morning) return 'earlyMorning';

  if (hour < afternoon) return 'morning';

  return hour < evening ? 'afternoon' : 'evening';
};

const weekdayTemplates = (weekday: number): readonly GreetingTemplate[] => {
  const key = String(weekday);

  return key in GREETINGS.weekdays ? GREETINGS.weekdays[key as WeekdayKey] : [];
};

const pickAt = (options: readonly GreetingTemplate[], fraction: number) => {
  const index = Math.min(options.length - 1, Math.max(0, Math.floor(fraction * options.length)));

  return options[index] ?? options[0];
};

const clampRoll = (roll: number) => (roll < 0 ? 0 : roll >= 1 ? 1 - Number.EPSILON : roll);

export type GreetingInput = {
  hour: number;
  weekday: number;
  name?: string | null;
  roll?: number;
};

const pickTemplate = (hour: number, weekday: number, roll: number) => {
  const r = clampRoll(roll);
  const { casual, sentinel } = GREETINGS.thresholds;

  if (r < casual) return pickAt(GREETINGS.timeOfDay[timeSlot(hour)], r / casual);

  if (r < sentinel) {
    const pool = [...GREETINGS.casual, ...weekdayTemplates(weekday)];

    return pickAt(pool, (r - casual) / (sentinel - casual));
  }

  return pickAt(GREETINGS.sentinel, (r - sentinel) / (1 - sentinel));
};

export const greeting = ({ hour, weekday, name, roll = Math.random() }: GreetingInput) => {
  const template = pickTemplate(hour, weekday, roll);
  const first = name?.trim().split(/\s+/)[0];

  if (!template) return first ? `Hello, ${first}` : 'Hello';

  return first ? template.named.replace('{name}', first) : template.plain;
};
