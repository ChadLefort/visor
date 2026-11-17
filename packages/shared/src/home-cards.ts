import * as z from 'zod/mini';

/** The cards Home can show under the greeting: the frame's kinds that make sense on a desk. */
export const HOME_CARD_KINDS = ['needs', 'today', 'todos', 'working', 'weather', 'clock'] as const;

/**
 * The kinds Home's grid adds: one Beszel system, and the busiest containers across them all. A
 * layout keeps them now; Home shows them once they join `HOME_CARD_KINDS`.
 */
export const HOME_GRID_CARD_KINDS = ['server', 'containers'] as const;

export const HomeCardKindSchema = z.enum(HOME_CARD_KINDS);

export type HomeCardKind = z.infer<typeof HomeCardKindSchema>;

const StoredHomeCardKindSchema = z.enum([...HOME_CARD_KINDS, ...HOME_GRID_CARD_KINDS]);

export type StoredHomeCardKind = z.infer<typeof StoredHomeCardKindSchema>;

/** Home lays its cards on three equal columns; a card takes one, two or all three. */
export const HOME_COLUMNS = 3;

export const HomeCardWidthSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export type HomeCardWidth = z.infer<typeof HomeCardWidthSchema>;

/**
 * Home's grid: 12 columns across, and rows as far down as the cards go. A card's box is in these
 * cells, at most 12 rows tall and starting no lower than row `rows - 1`.
 */
export const HOME_GRID = { columns: 12, rows: 1000, cardRows: 12 } as const;

export const HOME_CARDS_MAX = 24;

/** What a weather card shows, as the frame's weather cards: the weather now, the hours or the days. */
export const HOME_WEATHER_SHOWS = ['now', 'hourly', 'daily'] as const;

export const HomeWeatherShowsSchema = z.enum(HOME_WEATHER_SHOWS);

export type HomeWeatherShows = z.infer<typeof HomeWeatherShowsSchema>;

const cell = (max: number) => z.int().check(z.minimum(0), z.maximum(max));

const span = (max: number) => z.int().check(z.minimum(1), z.maximum(max));

// Loose, so a field a newer build adds is kept rather than costing the card.
const cardSchema = <Kind extends z.ZodMiniType<string>>(kind: Kind) =>
  z.looseObject({
    id: z.string().check(z.regex(/^[\w-]{1,40}$/)),
    kind,
    /** Columns of three it spans on a wide screen before it has a box. Unset means one. */
    width: z.optional(HomeCardWidthSchema),
    /** Its box on the grid, all four or none; a card without one is packed by `placeHomeCards`. */
    x: z.optional(cell(HOME_GRID.columns - 1)),
    y: z.optional(cell(HOME_GRID.rows - 1)),
    w: z.optional(span(HOME_GRID.columns)),
    h: z.optional(span(HOME_GRID.cardRows)),
    /** A server card's Beszel system, by its id. */
    system: z.optional(z.string().check(z.minLength(1), z.maxLength(64))),
    /** A weather card's; unset means `now`. */
    shows: z.optional(HomeWeatherShowsSchema),
  });

export const HomeCardSchema = cardSchema(HomeCardKindSchema);

export type HomeCard = z.infer<typeof HomeCardSchema>;

/** A card as saved, which may be of a kind Home doesn't show yet. */
export const StoredHomeCardSchema = cardSchema(StoredHomeCardKindSchema);

export type StoredHomeCard = z.infer<typeof StoredHomeCardSchema>;

/** What a card shows: two cards of one kind differ by their system or what they show. */
const contentOf = (card: StoredHomeCard) =>
  `${card.kind}\n${card.kind === 'server' ? (card.system ?? '') : ''}\n${
    card.kind === 'weather' ? (card.shows ?? 'now') : ''
  }`;

const unique = (cards: readonly StoredHomeCard[], key: (card: StoredHomeCard) => string) =>
  new Set(cards.map(key)).size === cards.length;

/**
 * Home's cards. Their boxes place them on the grid; cards without one keep the reading order of the
 * list. Each card shows something of its own: a kind once, a server once per system, weather once
 * per what it shows.
 */
export const HomeCardsSchema = z.array(StoredHomeCardSchema).check(
  z.maxLength(HOME_CARDS_MAX),
  z.refine((cards) => unique(cards, (card) => card.id), 'Each card needs its own id.'),
  z.refine((cards) => unique(cards, contentOf), 'A card shows once on Home.'),
);

/** Home before the owner customizes it: what needs you, the rest of today and to-dos. */
export const DEFAULT_HOME_CARDS: HomeCard[] = [
  { id: 'needs', kind: 'needs' },
  { id: 'today', kind: 'today' },
  { id: 'todos', kind: 'todos' },
];

export const homeCardWidth = (card: StoredHomeCard): HomeCardWidth => card.width ?? 1;

const cardsOf =
  <Card extends StoredHomeCard>(schema: z.ZodMiniType<Card>) =>
  (list: readonly unknown[]): Card[] => {
    const ids = new Set<string>();
    const contents = new Set<string>();

    return list
      .flatMap((item) => {
        const parsed = z.safeParse(schema, item);

        if (!parsed.success) return [];

        const content = contentOf(parsed.data);

        if (ids.has(parsed.data.id) || contents.has(content)) return [];

        ids.add(parsed.data.id);
        contents.add(content);

        return [parsed.data];
      })
      .slice(0, HOME_CARDS_MAX);
  };

/**
 * The cards of a stored or sent list, each id and content once, so a card from a newer build or a
 * broken one doesn't cost the rest. Settings keeps every kind a layout may hold.
 */
export const storedHomeCards = cardsOf(StoredHomeCardSchema);

/** The cards of a list this build can show. */
const knownHomeCards = cardsOf(HomeCardSchema);

/** Home's cards as saved, or `DEFAULT_HOME_CARDS` while the owner hasn't arranged them. */
export const homeCardsOf = (value: unknown): HomeCard[] =>
  Array.isArray(value) ? knownHomeCards(value) : DEFAULT_HOME_CARDS;
