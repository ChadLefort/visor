import * as z from 'zod/mini';

/** The cards Home can show under the greeting: the frame's kinds that make sense on a desk. */
export const HOME_CARD_KINDS = ['needs', 'today', 'todos', 'working', 'weather', 'clock'] as const;

export const HomeCardKindSchema = z.enum(HOME_CARD_KINDS);

export type HomeCardKind = z.infer<typeof HomeCardKindSchema>;

/** Home lays its cards on three equal columns; a card takes one, two or all three. */
export const HOME_COLUMNS = 3;

export const HomeCardWidthSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export type HomeCardWidth = z.infer<typeof HomeCardWidthSchema>;

export const HOME_CARDS_MAX = 12;

export const HomeCardSchema = z.strictObject({
  id: z.string().check(z.regex(/^[\w-]{1,40}$/)),
  kind: HomeCardKindSchema,
  /** Columns it spans on a wide screen. Unset means one. A phone shows every card full width. */
  width: z.optional(HomeCardWidthSchema),
});

export type HomeCard = z.infer<typeof HomeCardSchema>;

/**
 * Home's cards in reading order, which is their only position: wide screens fill the columns row by
 * row, a phone stacks them. Each kind shows once.
 */
export const HomeCardsSchema = z.array(HomeCardSchema).check(
  z.maxLength(HOME_CARDS_MAX),
  z.refine(
    (cards) => new Set(cards.map((card) => card.id)).size === cards.length,
    'Each card needs its own id.',
  ),
  z.refine(
    (cards) => new Set(cards.map((card) => card.kind)).size === cards.length,
    'A card shows once on Home.',
  ),
);

/** Home before the owner customizes it: what needs you, the rest of today and to-dos. */
export const DEFAULT_HOME_CARDS: HomeCard[] = [
  { id: 'needs', kind: 'needs' },
  { id: 'today', kind: 'today' },
  { id: 'todos', kind: 'todos' },
];

export const homeCardWidth = (card: HomeCard): HomeCardWidth => card.width ?? 1;

/**
 * The cards of a stored or sent list this build can show, each id and kind once, so a card from a
 * newer build or a broken one doesn't hide the rest.
 */
export const knownHomeCards = (list: readonly unknown[]): HomeCard[] => {
  const ids = new Set<string>();
  const kinds = new Set<HomeCardKind>();

  return list
    .flatMap((item) => {
      const parsed = z.safeParse(HomeCardSchema, item);

      if (!parsed.success || ids.has(parsed.data.id) || kinds.has(parsed.data.kind)) return [];

      ids.add(parsed.data.id);
      kinds.add(parsed.data.kind);

      return [parsed.data];
    })
    .slice(0, HOME_CARDS_MAX);
};

/** Home's cards as saved, or `DEFAULT_HOME_CARDS` while the owner hasn't arranged them. */
export const homeCardsOf = (value: unknown): HomeCard[] =>
  Array.isArray(value) ? knownHomeCards(value) : DEFAULT_HOME_CARDS;
