// The frame's layout v2 as rules both Visor and Settings, Frame follow: where a card may sit, what
// size a new card starts at, and how a saved layout is tidied before any frame draws it.
import {
  FRAME_GRID,
  FRAME_IDLE_AFTER_DEFAULT,
  FRAME_IDLE_KINDS,
  FRAME_LIMITS,
  FRAME_PANEL,
  type FrameCard,
  type FrameCardKind,
  type FrameLayout,
  type FramePage,
  type FrameScreen,
} from './frame';

type Size = { w: number; h: number };

type Box = Pick<FrameCard, 'x' | 'y' | 'w' | 'h'>;

/** A Home Assistant entity id's domain, like `light` for `light.kitchen`. */
export const entityDomain = (entity: string) => entity.slice(0, Math.max(0, entity.indexOf('.')));

const ENTITY_SIZES: Record<string, Size> = {
  climate: { w: 6, h: 4 },
  media_player: { w: 6, h: 3 },
  light: { w: 4, h: 2 },
  sensor: { w: 4, h: 2 },
};

const KIND_SIZES: Record<Exclude<FrameCardKind, 'entity'>, Size> = {
  needs: { w: 5, h: 6 },
  events: { w: 5, h: 4 },
  working: { w: 5, h: 3 },
  todos: { w: 5, h: 6 },
  clock: { w: 5, h: 3 },
  'weather-now': { w: 4, h: 3 },
  'weather-hourly': { w: 10, h: 4 },
  'weather-daily': { w: 10, h: 5 },
  camera: { w: 6, h: 4 },
  server: { w: 5, h: 4 },
  containers: { w: 5, h: 4 },
};

/** The size a new card starts at, by what it shows: a thermostat wide, a switch small. */
export const defaultCardSize = (kind: FrameCardKind, entity?: string): Size =>
  kind === 'entity'
    ? (ENTITY_SIZES[entityDomain(entity ?? '')] ?? { w: 4, h: 2 })
    : KIND_SIZES[kind];

/** The first row cards may use: a tab's row 0 is its header, the idle photos have none. */
export const firstRow = (idle: boolean) => (idle ? 0 : 1);

export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A card moved and shrunk to lie inside the grid, below the header on a tab. */
export const clampCard = <T extends Box>(card: T, top: number): T => {
  const w = Math.min(Math.max(1, card.w), FRAME_GRID.columns);
  const h = Math.min(Math.max(1, card.h), FRAME_GRID.rows - top);
  const x = Math.min(Math.max(0, card.x), FRAME_GRID.columns - w);
  const y = Math.min(Math.max(top, card.y), FRAME_GRID.rows - h);

  return { ...card, x, y, w, h };
};

/** The first free spot, row by row, where a card of this size fits beside the others. */
export const findSpot = (cards: readonly Box[], { w, h }: Size, top: number) => {
  for (let y = top; y + h <= FRAME_GRID.rows; y++)
    for (let x = 0; x + w <= FRAME_GRID.columns; x++)
      if (!cards.some((card) => overlaps(card, { x, y, w, h }))) return { x, y };

  return undefined;
};

/** Which cards overlap another, by id, so an editor can mark them. */
export const overlapping = (cards: readonly FrameCard[]) =>
  new Set(
    cards.flatMap((card) =>
      cards.some((other) => other.id !== card.id && overlaps(card, other)) ? [card.id] : [],
    ),
  );

const sameContent = (a: FrameCard, b: FrameCard) =>
  a.kind === b.kind &&
  (((a.kind === 'entity' || a.kind === 'camera') && a.entity === b.entity) ||
    (a.kind === 'server' && a.system === b.system));

/**
 * A screen's cards as a frame can draw them: inside the grid, below the header, with ids unique,
 * each entity once, every entity and camera card naming its entity and every server card its system,
 * `ring` on cameras, `steps` on lights and `system` on server cards only, and no card over another;
 * the later of two that clash goes.
 */
export const tidyCards = (
  cards: readonly FrameCard[],
  { idle }: { idle: boolean },
): FrameCard[] => {
  const kept: FrameCard[] = [];
  const kinds: readonly string[] = FRAME_IDLE_KINDS;

  for (const card of cards) {
    // Only a camera rings, only a light has brightness steps, and only a server card a system.
    const { ring, steps, system, ...rest } = clampCard(card, firstRow(idle));
    const light = card.kind === 'entity' && entityDomain(card.entity ?? '') === 'light';

    const placed = {
      ...rest,
      ...(card.kind === 'camera' && ring !== undefined ? { ring } : {}),
      ...(light && steps ? { steps } : {}),
      ...(card.kind === 'server' && system ? { system } : {}),
    };

    if (
      (idle && !kinds.includes(card.kind)) ||
      ((card.kind === 'entity' || card.kind === 'camera') && !card.entity) ||
      (card.kind === 'server' && !card.system) ||
      kept.some(
        (other) => other.id === card.id || sameContent(other, placed) || overlaps(other, placed),
      )
    )
      continue;

    kept.push(placed);
  }

  return kept;
};

const isEntityCard = (card: FrameCard): card is FrameCard & { entity: string } =>
  card.kind === 'entity' && Boolean(card.entity);

/** Reading order on a page: top to bottom, then left to right. */
const byPlace = (a: FrameCard, b: FrameCard) => a.y - b.y || a.x - b.x;

/** Every card of a tab, page by page, each page in reading order. */
export const tabCards = (tab: Pick<FrameScreen, 'pages'>) =>
  tab.pages.flatMap((page) => [...page.cards].sort(byPlace));

/** The pinned entities: the entity cards across all tabs and pages, in order, each once. */
export const pinnedEntities = (layout: Pick<FrameLayout, 'tabs'>) => [
  ...new Set(
    layout.tabs.flatMap((tab) =>
      tabCards(tab)
        .filter(isEntityCard)
        .map((card) => card.entity),
    ),
  ),
];

// Entity cards past the pinned limit, across tabs and pages in order, go.
const capEntities = (tabs: FrameScreen[]) => {
  const seen = new Set<string>();

  const keep = (card: FrameCard) => {
    if (!isEntityCard(card) || seen.has(card.entity)) return true;

    if (seen.size >= FRAME_LIMITS.pinned) return false;

    seen.add(card.entity);

    return true;
  };

  return tabs.map((tab) => ({
    ...tab,
    pages: tab.pages.map((page) => ({ cards: page.cards.filter(keep) })),
  }));
};

// A tab's pages tidied one by one: a card whose id or entity an earlier page already has goes.
const tidyPages = (pages: readonly FramePage[]) => {
  const ids = new Set<string>();
  const entities = new Set<string>();

  return pages.map((page) => {
    const cards = tidyCards(
      page.cards.filter((card) => !ids.has(card.id) && !(card.entity && entities.has(card.entity))),
      { idle: false },
    );

    for (const card of cards) {
      ids.add(card.id);

      if (card.entity) entities.add(card.entity);
    }

    return { cards };
  });
};

/**
 * A layout every frame can draw: each tab once and its pages tidied, the idle cards too, and the
 * idle timeout and the panels' look filled in.
 */
export const tidyLayout = (layout: FrameLayout): FrameLayout => {
  const tabs = layout.tabs
    .filter((tab, index, all) => all.findIndex((other) => other.id === tab.id) === index)
    .map((tab) => ({ ...tab, pages: tidyPages(tab.pages) }));

  return {
    ...layout,
    idleAfter: layout.idleAfter ?? FRAME_IDLE_AFTER_DEFAULT,
    panelOpacity: layout.panelOpacity ?? FRAME_PANEL.opacity.default,
    panelBlur: layout.panelBlur ?? FRAME_PANEL.blur.default,
    tabs: capEntities(tabs),
    idle: tidyCards(layout.idle, { idle: true }),
  };
};

/** Cards for entities, each at its kind's size in the first spot that fits, in order. */
export const packEntityCards = (
  entities: readonly string[],
  size: (entity: string) => Size = (entity) => defaultCardSize('entity', entity),
  existing: readonly FrameCard[] = [],
) => {
  const cards: FrameCard[] = [...existing];

  for (const entity of entities) {
    const wanted = size(entity);

    // A card that doesn't fit at its size tries its kind's default, then the smallest.
    const fits = [wanted, defaultCardSize('entity', entity), { w: 2, h: 1 }].find((option) =>
      findSpot(cards, option, firstRow(false)),
    );

    const spot = fits && findSpot(cards, fits, firstRow(false));

    if (fits && spot)
      cards.push({ id: entity.slice(0, 64), kind: 'entity', entity, ...spot, ...fits });
  }

  return cards.slice(existing.length);
};

/**
 * Cards placed again in reading order at their own sizes, as the frame packs a room's cards when
 * its chip is picked: each at the first free spot, row by row from the top left, a new page when
 * one doesn't fit. Give them in reading order, as `tabCards` does.
 */
export const packCards = <T extends Box>(
  cards: readonly T[],
  columns: number = FRAME_GRID.columns,
  rows: number = FRAME_GRID.rows - 1,
): { cards: T[] }[] => {
  const top = FRAME_GRID.rows - rows;
  const pages: T[][] = [[]];

  const spotOn = (placed: readonly Box[], { w, h }: Size) => {
    for (let y = top; y + h <= top + rows; y++)
      for (let x = 0; x + w <= columns; x++)
        if (!placed.some((card) => overlaps(card, { x, y, w, h }))) return { x, y };

    return undefined;
  };

  for (const card of cards) {
    const size = { w: Math.min(card.w, columns), h: Math.min(card.h, rows) };
    const page = pages[pages.length - 1];
    const spot = page && spotOn(page, size);

    if (page && spot) page.push({ ...card, ...size, ...spot });
    else pages.push([{ ...card, ...size, x: 0, y: top }]);
  }

  return pages.map((placed) => ({ cards: placed }));
};

/**
 * How far a centered page's cards shift as one block, in cells: their bounds to the middle of the
 * grid below row `top`. Half a cell when the space left is odd; nothing for an empty page.
 */
export const centerOffset = (cards: readonly Box[], top: number) => {
  if (!cards.length) return { x: 0, y: 0 };

  const left = Math.min(...cards.map((card) => card.x));
  const right = Math.max(...cards.map((card) => card.x + card.w));
  const upper = Math.min(...cards.map((card) => card.y));
  const lower = Math.max(...cards.map((card) => card.y + card.h));

  return {
    x: (FRAME_GRID.columns - right - left) / 2,
    y: (FRAME_GRID.rows + top - lower - upper) / 2,
  };
};

/** What packing reads of a card: its id, place and size. */
export type PackBox = { id: string; x: number; y: number; w: number; h: number };

const at = (id: string, x: number, y: number, w: number, h: number): PackBox => ({
  id,
  x,
  y,
  w,
  h,
});

/**
 * `packCards`'s cases as data, inputs and the pages they pack into, which the frames' ports check
 * themselves against. Cards here carry only what packing reads.
 */
export const FRAME_PACK_CASES: readonly { name: string; cards: PackBox[]; pages: PackBox[][] }[] = [
  {
    name: "the owner's Home with Office picked packs into row 1 from the left, with no gaps",
    cards: [
      at('lights', 6, 1, 5, 2),
      at('desk', 6, 3, 5, 2),
      at('temperature', 6, 5, 5, 2),
      at('humidity', 6, 7, 5, 2),
    ],
    pages: [
      [
        at('lights', 0, 1, 5, 2),
        at('desk', 5, 1, 5, 2),
        at('temperature', 10, 1, 5, 2),
        at('humidity', 0, 3, 5, 2),
      ],
    ],
  },
  {
    name: 'a card that no longer fits starts a new page',
    cards: [at('a', 0, 1, 16, 5), at('b', 0, 6, 8, 4), at('c', 8, 6, 8, 4), at('d', 0, 1, 6, 6)],
    pages: [
      [at('a', 0, 1, 16, 5), at('b', 0, 6, 8, 4), at('c', 8, 6, 8, 4)],
      [at('d', 0, 1, 6, 6)],
    ],
  },
];

/**
 * `centerOffset`'s cases on a tab, below its header row, as data the frames' ports check
 * themselves against.
 */
export const FRAME_CENTER_CASES: readonly {
  name: string;
  cards: PackBox[];
  offset: { x: number; y: number };
}[] = [
  {
    name: "the owner's six servers, 15 columns by 8 rows, move half a cell right and down",
    cards: [
      at('a', 0, 1, 5, 4),
      at('b', 5, 1, 5, 4),
      at('c', 10, 1, 5, 4),
      at('d', 0, 5, 5, 4),
      at('e', 5, 5, 5, 4),
      at('f', 10, 5, 5, 4),
    ],
    offset: { x: 0.5, y: 0.5 },
  },
  {
    name: 'a page the cards fill stays put',
    cards: [at('a', 0, 1, 16, 9)],
    offset: { x: 0, y: 0 },
  },
  {
    name: 'a card in the bottom right corner moves to the middle',
    cards: [at('a', 12, 7, 4, 3)],
    offset: { x: -6, y: -3 },
  },
  { name: 'an empty page stays put', cards: [], offset: { x: 0, y: 0 } },
];
