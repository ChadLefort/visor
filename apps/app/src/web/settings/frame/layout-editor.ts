import { FRAME_GRID, FRAME_IDLE_AFTER_DEFAULT, FRAME_PAGES_MAX } from '@visor/shared/frame/frame';
import type {
  FrameCard,
  FrameCardKind,
  FrameEntityCatalog,
  FrameLayout,
  FrameScreen,
} from '@visor/shared/frame/frame';
import {
  busyRows,
  cameraVariant,
  climateVariant,
  lightVariant,
  sensorVariant,
  serverParts,
  weatherNowVariant,
} from '@visor/shared/frame/frame-cards';
import type { CardSize } from '@visor/shared/frame/frame-cards';
import {
  centerOffset,
  clampCard,
  defaultCardSize,
  entityDomain,
  findSpot,
  firstRow,
} from '@visor/shared/frame/frame-layout';
import { overlaps } from '@visor/shared/grid/grid';
import type { CSSProperties } from 'react';

import { stepBox } from '~/web/shared/grid-edit';
import type { GridEditMode } from '~/web/shared/grid-edit';

export const IDLE_SCREEN = 'idle';

export const NIGHT_SCREEN = 'night';

export const CARD_LIBRARY: { kind: FrameCardKind; label: string; hint: string }[] = [
  { kind: 'needs', label: 'Needs you', hint: "What's waiting on you" },
  { kind: 'events', label: 'Events', hint: 'Today, then tomorrow' },
  { kind: 'calendar', label: 'Calendar', hint: 'Month, week and agenda' },
  { kind: 'todos', label: 'Todos', hint: 'Open ones, soonest first' },
  { kind: 'working', label: 'Working', hint: 'Agents and next crons' },
  { kind: 'weather-now', label: 'Weather', hint: 'Now, next hours or days' },
  { kind: 'clock', label: 'Clock', hint: 'Time and date' },
  { kind: 'server', label: 'Server', hint: 'One of Beszel’s systems' },
  { kind: 'containers', label: 'Busiest containers', hint: 'Across every server' },
];

export const CARD_LABELS: Record<FrameCardKind, string> = {
  needs: 'Needs you',
  events: 'Events',
  calendar: 'Calendar',
  working: 'Working',
  todos: 'Todos',
  clock: 'Clock',
  'weather-now': 'Weather now',
  'weather-hourly': 'Hourly forecast',
  'weather-daily': 'Daily forecast',
  entity: 'Device',
  camera: 'Camera',
  server: 'Server',
  containers: 'Busiest containers',
};

export type Preset = { id: 'small' | 'medium' | 'large'; label: string; w: number; h: number };

const preset = (
  small: [number, number],
  medium?: [number, number],
  large?: [number, number],
): Preset[] => [
  { id: 'small', label: 'Small', w: small[0], h: small[1] },
  ...(medium ? [{ id: 'medium' as const, label: 'Medium', w: medium[0], h: medium[1] }] : []),
  ...(large ? [{ id: 'large' as const, label: 'Large', w: large[0], h: large[1] }] : []),
];

const LIST = preset([4, 3], [5, 6], [6, 9]);

export const cardPresets = (card: Pick<FrameCard, 'kind' | 'entity'>): Preset[] => {
  if (card.kind === 'entity') {
    const domain = entityDomain(card.entity ?? '');

    if (domain === 'climate') return preset([3, 2], [6, 2], [6, 5]);

    if (domain === 'sensor') return preset([3, 2], [5, 3]);

    if (domain === 'light') return preset([3, 2], [3, 4]);

    return preset([3, 2], [4, 2]);
  }

  const presets: Record<Exclude<FrameCardKind, 'entity'>, Preset[]> = {
    needs: LIST,
    events: LIST,
    calendar: preset([8, 6], [12, 7], [16, 9]),
    working: LIST,
    todos: LIST,
    clock: preset([3, 2], [5, 3], [8, 4]),
    'weather-now': preset([3, 2], [4, 3], [6, 6]),
    'weather-hourly': preset([8, 3], [10, 4], [16, 5]),
    'weather-daily': preset([8, 3], [10, 5], [16, 6]),
    camera: preset([3, 2], [6, 4], [10, 7]),
    server: preset([4, 3], [5, 4], [6, 5]),
    containers: preset([4, 3], [5, 4], [6, 6]),
  };

  return presets[card.kind];
};

export type CardLook =
  | 'climate-number'
  | 'climate-row'
  | 'climate-dial'
  | 'sensor-value'
  | 'sensor-graph'
  | 'light-slider'
  | 'light-bar'
  | 'device'
  | 'weather-temp'
  | 'weather-condition'
  | 'weather-details'
  | 'list'
  | 'calendar'
  | 'camera-event'
  | 'camera-video'
  | 'clock'
  | 'hourly'
  | 'daily'
  | 'server-meters'
  | 'server-details';

const entityLook = (domain: string, size: CardSize): CardLook => {
  if (domain === 'climate') return `climate-${CLIMATE_LOOKS[climateVariant(size)]}`;

  if (domain === 'sensor') return sensorVariant(size) === 'graph' ? 'sensor-graph' : 'sensor-value';

  if (domain === 'light') return lightVariant(size) === 'bar' ? 'light-bar' : 'light-slider';

  return 'device';
};

const CLIMATE_LOOKS = { small: 'number', row: 'row', dial: 'dial' } as const;

const WEATHER_LOOKS = {
  small: 'weather-temp',
  medium: 'weather-condition',
  full: 'weather-details',
} as const;

export const cardLook = ({ kind, entity, w, h }: FrameCard): CardLook => {
  const size = { w, h };

  if (kind === 'entity') return entityLook(entityDomain(entity ?? ''), size);

  if (kind === 'weather-now') return WEATHER_LOOKS[weatherNowVariant(size)];

  if (kind === 'camera') return cameraVariant(size) === 'live' ? 'camera-video' : 'camera-event';

  if (kind === 'clock') return 'clock';

  if (kind === 'calendar') return 'calendar';

  if (kind === 'weather-hourly') return 'hourly';

  if (kind === 'weather-daily') return 'daily';

  if (kind === 'server') return serverParts(size).details ? 'server-details' : 'server-meters';

  return 'list';
};

const LOOK_TEXT: Record<CardLook, string | undefined> = {
  'climate-number': 'Number and mode',
  'climate-row': 'Minus, target, plus',
  'climate-dial': 'Dial and modes',
  'sensor-value': 'Value',
  'sensor-graph': 'Value and 24 h graph',
  'light-slider': 'Brightness track',
  'light-bar': 'Brightness bar',
  device: undefined,
  'weather-temp': 'Temperature',
  'weather-condition': 'Condition, high, low',
  'weather-details': 'Details too',
  list: undefined,
  calendar: 'Month, week and agenda',
  'camera-event': 'Last event',
  'camera-video': 'Live video',
  clock: undefined,
  hourly: undefined,
  daily: undefined,
  'server-meters': 'CPU, memory and disk',
  'server-details': 'Meters with sizes and network',
};

export const listRows = (h: number) => Math.max(1, Math.floor((h * 80 - 48) / 56));

export const cardVariant = (card: FrameCard) => {
  const look = cardLook(card);

  if (look !== 'list') return LOOK_TEXT[look];

  return `About ${card.kind === 'containers' ? busyRows(card) : listRows(card.h)} rows`;
};

export const screenCards = (layout: FrameLayout, screen: string, page = 0) =>
  screen === IDLE_SCREEN
    ? layout.idle
    : (layout.tabs.find((tab) => tab.id === screen)?.pages[page]?.cards ?? []);

export const withCards = (
  layout: FrameLayout,
  screen: string,
  cards: FrameCard[],
  page = 0,
): FrameLayout =>
  screen === IDLE_SCREEN
    ? { ...layout, idle: cards }
    : {
        ...layout,
        tabs: layout.tabs.map((tab) =>
          tab.id === screen
            ? { ...tab, pages: tab.pages.map((item, at) => (at === page ? { cards } : item)) }
            : tab,
        ),
      };

export const addPage = (layout: FrameLayout, screen: string): FrameLayout => ({
  ...layout,
  tabs: layout.tabs.map((tab) =>
    tab.id === screen && tab.pages.length < FRAME_PAGES_MAX
      ? { ...tab, pages: [...tab.pages, { cards: [] }] }
      : tab,
  ),
});

export const removePage = (layout: FrameLayout, screen: string, page: number): FrameLayout => ({
  ...layout,
  tabs: layout.tabs.map((tab) =>
    tab.id === screen && tab.pages.length > 1
      ? { ...tab, pages: tab.pages.filter((_, at) => at !== page) }
      : tab,
  ),
});

export const orderPages = (
  layout: FrameLayout,
  screen: string,
  order: readonly number[],
): FrameLayout => ({
  ...layout,
  tabs: layout.tabs.map((tab) =>
    tab.id === screen
      ? { ...tab, pages: order.flatMap((at) => (tab.pages[at] ? [tab.pages[at]] : [])) }
      : tab,
  ),
});

export const moveToPage = (
  layout: FrameLayout,
  screen: string,
  card: FrameCard,
  from: number,
  to: number,
): FrameLayout | undefined => {
  const target = screenCards(layout, screen, to);
  const spot = findSpot(target, card, firstRow(false));

  if (!spot) return undefined;

  const left = withCards(
    layout,
    screen,
    screenCards(layout, screen, from).filter((item) => item.id !== card.id),
    from,
  );

  return withCards(left, screen, [...target, { ...card, ...spot }], to);
};

export const nudgeCard = (
  card: FrameCard,
  { dx = 0, dy = 0, dw = 0, dh = 0 }: { dx?: number; dy?: number; dw?: number; dh?: number },
  idle: boolean,
) =>
  clampCard(
    dw || dh
      ? stepBox(card, { dx: dw, dy: dh }, 'resize', FRAME_GRID)
      : stepBox(card, { dx, dy }, 'move', FRAME_GRID),
    firstRow(idle),
  );

const dragOptions = (card: FrameCard, mode: GridEditMode, top: number) => {
  const options: FrameCard[] = [];

  if (mode === 'move') {
    for (let y = top; y + card.h <= FRAME_GRID.rows; y++) {
      for (let x = 0; x + card.w <= FRAME_GRID.columns; x++) options.push({ ...card, x, y });
    }
  } else {
    for (let h = 1; card.y + h <= FRAME_GRID.rows; h++) {
      for (let w = 1; card.x + w <= FRAME_GRID.columns; w++) options.push({ ...card, w, h });
    }
  }

  return options;
};

/**
 * Where a dragged card goes, from how far the pointer moved in cells. On a centered page the block
 * moves when the card changes its bounds, so the card takes the saved place whose centered drawing
 * puts its corner nearest the pointer, the nearer to where it started of two as near: what shows
 * while it's dragged is where it stays.
 */
export const dragCard = (
  cards: readonly FrameCard[],
  card: FrameCard,
  { dx, dy }: { dx: number; dy: number },
  mode: GridEditMode,
  { idle, center }: { idle: boolean; center: boolean },
) => {
  const [x, y] = [Math.round(dx), Math.round(dy)];

  if (!center) return nudgeCard(card, mode === 'move' ? { dx: x, dy: y } : { dw: x, dh: y }, idle);

  const top = firstRow(idle);
  const others = cards.filter((item) => item.id !== card.id);

  // The drawn top left when moving, the drawn bottom right when resizing.
  const corner = (placed: FrameCard) => {
    const offset = centerOffset([...others, placed], top);
    const [w, h] = mode === 'move' ? [0, 0] : [placed.w, placed.h];

    return { x: placed.x + w + offset.x, y: placed.y + h + offset.y };
  };

  const from = corner(card);

  const away = (placed: FrameCard) => {
    const at = corner(placed);
    const moved = Math.abs(placed.x - card.x) + Math.abs(placed.y - card.y);
    const grown = Math.abs(placed.w - card.w) + Math.abs(placed.h - card.h);

    return [Math.abs(at.x - from.x - dx) + Math.abs(at.y - from.y - dy), moved + grown] as const;
  };

  return dragOptions(card, mode, top).reduce((best, option) => {
    const [a, b] = [away(option), away(best)];

    return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? option : best;
  }, card);
};

const freshId = (cards: readonly FrameCard[], base: string) => {
  const taken = new Set(cards.map((card) => card.id));
  const stem = base.slice(0, 56);

  if (!taken.has(stem)) return stem;

  let number = 2;

  while (taken.has(`${stem}-${number}`)) number++;

  return `${stem}-${number}`;
};

/**
 * Where a card dropped from the library goes, from the cell it was dropped on as the grid draws it.
 * On a centered page the new card moves the block, so it takes the free saved place whose centered
 * drawing lands nearest that cell; off it, the cell is the place. Undefined when no free place is
 * left there, for the caller's first free spot.
 */
export const dropCard = (
  cards: readonly FrameCard[],
  card: FrameCard,
  drawn: { x: number; y: number },
  { idle, center }: { idle: boolean; center: boolean },
): FrameCard | undefined => {
  const top = firstRow(idle);
  const free = (placed: FrameCard) => !cards.some((other) => overlaps(other, placed));

  if (!center) {
    const there = clampCard({ ...card, ...drawn }, top);

    return free(there) ? there : undefined;
  }

  const away = (placed: FrameCard) => {
    const offset = centerOffset([...cards, placed], top);

    return Math.abs(placed.x + offset.x - drawn.x) + Math.abs(placed.y + offset.y - drawn.y);
  };

  return dragOptions(card, 'move', top)
    .filter(free)
    .reduce<FrameCard | undefined>(
      (best, option) => (!best || away(option) < away(best) ? option : best),
      undefined,
    );
};

export const addCard = (
  cards: readonly FrameCard[],
  { kind, entity, system }: { kind: FrameCardKind; entity?: string; system?: string },
  idle: boolean,
): FrameCard | undefined => {
  const [smallest] = cardPresets({ kind, entity });

  for (const size of [defaultCardSize(kind, entity), smallest, { w: 1, h: 1 }]) {
    const spot = size && findSpot(cards, size, firstRow(idle));

    if (size && spot) {
      return {
        id: freshId(cards, entity ?? system ?? kind),
        kind,
        ...(system ? { system } : {}),
        ...(entity ? { entity } : {}),
        ...spot,
        w: size.w,
        h: size.h,
      };
    }
  }

  return undefined;
};

const tabId = (tabs: readonly FrameScreen[]) => {
  let number = 1;

  while (tabs.some((tab) => tab.id === `tab-${number}`)) number++;

  return `tab-${number}`;
};

export const addTab = (layout: FrameLayout): FrameLayout => ({
  ...layout,
  tabs: [
    ...layout.tabs,
    { id: tabId(layout.tabs), title: 'New tab', areaChips: false, pages: [{ cards: [] }] },
  ],
});

export const changeTab = (
  layout: FrameLayout,
  id: string,
  change: Partial<Pick<FrameScreen, 'title' | 'areaChips' | 'center' | 'icon'>>,
): FrameLayout => ({
  ...layout,
  tabs: layout.tabs.map((tab) => (tab.id === id ? { ...tab, ...change } : tab)),
});

export const removeTab = (layout: FrameLayout, id: string): FrameLayout =>
  layout.tabs.length > 1 ? { ...layout, tabs: layout.tabs.filter((tab) => tab.id !== id) } : layout;

export const moveTabs = (
  layout: FrameLayout,
  moved: ReadonlySet<string>,
  target: string,
  position: 'before' | 'after',
): FrameLayout => {
  const kept = layout.tabs.filter((tab) => !moved.has(tab.id));
  const moving = layout.tabs.filter((tab) => moved.has(tab.id));
  const at = kept.findIndex((tab) => tab.id === target);

  if (at < 0) return layout;

  const index = position === 'before' ? at : at + 1;

  return { ...layout, tabs: [...kept.slice(0, index), ...moving, ...kept.slice(index)] };
};

export const changeCard = (
  layout: FrameLayout,
  screen: string,
  card: FrameCard,
  page = 0,
): FrameLayout =>
  withCards(
    layout,
    screen,
    screenCards(layout, screen, page).map((item) => (item.id === card.id ? card : item)),
    page,
  );

export const cardPlace = ({
  x,
  y,
  w,
  h,
}: Pick<FrameCard, 'x' | 'y' | 'w' | 'h'>): CSSProperties => ({
  left: `${(x / FRAME_GRID.columns) * 100}%`,
  top: `${(y / FRAME_GRID.rows) * 100}%`,
  width: `${(w / FRAME_GRID.columns) * 100}%`,
  height: `${(h / FRAME_GRID.rows) * 100}%`,
});

export type SystemName = { id: string; name: string };

export const cardName = (
  card: Pick<FrameCard, 'kind' | 'entity' | 'system'>,
  catalog: FrameEntityCatalog | undefined,
  labels: Record<FrameCard['kind'], string>,
  systems: readonly SystemName[] = [],
) => {
  if (card.kind === 'server') {
    return systems.find((system) => system.id === card.system)?.name ?? labels.server;
  }

  if (!card.entity) return labels[card.kind];

  const entity = catalog?.entities.find((item) => item.id === card.entity);

  return entity?.shortName ?? entity?.name ?? card.entity;
};

export const clockLabel = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const hour = hours % 12 || 12;

  return `${hour}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''} ${hours < 12 ? 'AM' : 'PM'}`;
};

const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

export const clockFace = (at: number) => CLOCK.format(at).replace(/ [AP]M$/, '');

const LONG_DAY = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

const SHORT_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

export const longDay = (at: number) => LONG_DAY.format(at);

export const shortDay = (at: string) => SHORT_DAY.format(new Date(at));

export const rowTime = (at: string) => CLOCK.format(new Date(at));

export const showingText = (layout: FrameLayout, screen: string | undefined) => {
  if (!screen || screen === IDLE_SCREEN) return 'photos';

  if (screen === NIGHT_SCREEN) return 'the night clock';

  return layout.tabs.find((tab) => tab.id === screen)?.title ?? 'a tab';
};

export const CARD_DRAG = 'application/x-visor-frame-card';

export const hasRoom = (card: FrameCard) => card.kind === 'entity' || card.kind === 'camera';

export const tabAreas = (
  cards: readonly FrameCard[],
  catalog: FrameEntityCatalog | undefined,
  icons: FrameLayout['areaIcons'] = {},
) => {
  const rooms = new Set(
    cards.flatMap((card) => {
      const area =
        hasRoom(card) && catalog?.entities.find((entity) => entity.id === card.entity)?.area;

      return area ? [area] : [];
    }),
  );

  return (catalog?.areas ?? [])
    .filter((area) => rooms.has(area.id))
    .map(({ id, name, icon }) => {
      const shown = icons[id] ?? icon;

      return { id, name, ...(shown ? { icon: shown } : {}) };
    });
};

export const idleLabel = (seconds: number) => {
  if (seconds === 0) return 'Never';

  return seconds < 60 ? `${seconds} s` : `${seconds / 60} min`;
};

export const idleSentence = (seconds: number | undefined) => {
  const after = seconds ?? FRAME_IDLE_AFTER_DEFAULT;

  return after === 0
    ? 'It stays on the dashboard until someone taps the photos button.'
    : `After ${idleLabel(after)} without a touch, the frame goes back to photos.`;
};

export const nextSystem = (systems: readonly SystemName[], placed: readonly FrameCard[]) =>
  (systems.find((system) => !placed.some((card) => card.system === system.id)) ?? systems[0])?.id;

export const SCALES = [
  { id: 'compact', label: 'Compact' },
  { id: 'standard', label: 'Standard' },
  { id: 'large', label: 'Large' },
] as const;
