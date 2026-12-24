import * as z from 'zod/mini';

import type { ViewId } from '../navigation/views';

export const HOME_CARD_KINDS = [
  'needs',
  'today',
  'todos',
  'working',
  'weather',
  'clock',
  'server',
  'containers',
] as const;

export const HomeCardKindSchema = z.enum(HOME_CARD_KINDS);

export type HomeCardKind = z.infer<typeof HomeCardKindSchema>;

/** The view a card shows a part of. With that view off, Home leaves the card out. */
export const HOME_CARD_VIEWS: Partial<Record<HomeCardKind, ViewId>> = {
  today: 'calendar',
  todos: 'todos',
};

export const HOME_CARD_LABELS = {
  needs: { title: 'Needs you', hint: "What's waiting on you" },
  today: { title: 'Today', hint: 'The rest of the day' },
  todos: { title: 'Todos', hint: 'Open ones, soonest first' },
  working: { title: 'Working', hint: 'Agents and next crons' },
  weather: { title: 'Weather', hint: 'Now, the hours or the days' },
  clock: { title: 'Clock', hint: 'Time and date' },
  server: { title: 'Server', hint: 'One system from Beszel' },
  containers: { title: 'Busiest containers', hint: 'Across your servers' },
} as const satisfies Record<HomeCardKind, { title: string; hint: string }>;

export const HOME_USAGE_CORNERS = ['off', 'top-left', 'top-right'] as const;

export const HomeUsageCornerSchema = z.enum(HOME_USAGE_CORNERS);

export type HomeUsageCorner = z.infer<typeof HomeUsageCornerSchema>;

export const DEFAULT_HOME_USAGE_CORNER: HomeUsageCorner = 'top-right';

export const HOME_USAGE_CORNER_LABELS = {
  off: 'Off',
  'top-left': 'Top left',
  'top-right': 'Top right',
} as const satisfies Record<HomeUsageCorner, string>;

export const homeUsageCornerOf = (value: unknown): HomeUsageCorner => {
  const parsed = z.safeParse(HomeUsageCornerSchema, value);

  return parsed.success ? parsed.data : DEFAULT_HOME_USAGE_CORNER;
};

export const HOME_CARDS_MAX = 24;

const CARD_ROWS = 12;

export const HOME_GRID = {
  columns: 12,
  rows: HOME_CARDS_MAX * CARD_ROWS,
  cardRows: CARD_ROWS,
} as const;

export const HOME_WEATHER_SHOWS = ['now', 'hourly', 'daily'] as const;

export const HomeWeatherShowsSchema = z.enum(HOME_WEATHER_SHOWS);

export type HomeWeatherShows = z.infer<typeof HomeWeatherShowsSchema>;

const cell = (max: number) => z.int().check(z.minimum(0), z.maximum(max));

const span = (max: number) => z.int().check(z.minimum(1), z.maximum(max));

// Loose, so a field a newer build adds is kept rather than costing the card.
export const HomeCardSchema = z.looseObject({
  id: z.string().check(z.regex(/^[\w-]{1,40}$/)),
  kind: HomeCardKindSchema,
  x: z.optional(cell(HOME_GRID.columns - 1)),
  y: z.optional(cell(HOME_GRID.rows - 1)),
  w: z.optional(span(HOME_GRID.columns)),
  h: z.optional(span(HOME_GRID.cardRows)),
  system: z.optional(z.string().check(z.minLength(1), z.maxLength(64))),
  shows: z.optional(HomeWeatherShowsSchema),
});

export type HomeCard = z.infer<typeof HomeCardSchema>;

export type StoredHomeCard = HomeCard;

/**
 * Home's cards. Their boxes place them on the grid; cards without one keep the reading order of the
 * list. Ids are their only identity: a kind may show more than once, like a server per system or
 * weather per what it shows, and two alike are allowed, so a card added before it's set up, or
 * copied before it's changed, saves at once.
 */
export const HomeCardsSchema = z.array(HomeCardSchema).check(
  z.maxLength(HOME_CARDS_MAX),
  z.refine(
    (cards) => new Set(cards.map((card) => card.id)).size === cards.length,
    'Each card needs its own id.',
  ),
);

export const DEFAULT_HOME_CARDS: HomeCard[] = [
  { id: 'needs', kind: 'needs' },
  { id: 'today', kind: 'today' },
  { id: 'todos', kind: 'todos' },
];

export const storedHomeCards = (list: readonly unknown[]): HomeCard[] => {
  const ids = new Set<string>();

  return list
    .flatMap((item) => {
      const parsed = z.safeParse(HomeCardSchema, item);

      if (!parsed.success || ids.has(parsed.data.id)) return [];

      ids.add(parsed.data.id);

      return [parsed.data];
    })
    .slice(0, HOME_CARDS_MAX);
};

export const homeCardsOf = (value: unknown): HomeCard[] =>
  Array.isArray(value) ? storedHomeCards(value) : DEFAULT_HOME_CARDS;
