import { overlaps, stepBox } from '@visor/shared/grid/grid';
import type { GridEditMode } from '@visor/shared/grid/grid';

import { FRAME_ICON_NAMES } from '../icons/icon-names';
import { FRAME_ICONS } from '../icons/icons';
import type { FrameIconName } from '../icons/icons';
import {
  FRAME_GRID,
  FRAME_IDLE_AFTER_DEFAULT,
  FRAME_PAGES_MAX,
  FRAME_TABS_MAX,
} from '../wire/frame';
import type {
  FrameCard,
  FrameCardKind,
  FrameEntityCatalog,
  FrameEntityOption,
  FrameLayout,
  FrameScreen,
} from '../wire/frame';
import {
  busyRows,
  cameraVariant,
  climateVariant,
  lightVariant,
  sensorVariant,
  serverParts,
  weatherNowVariant,
} from './cards';
import type { CardSize } from './cards';
import {
  centerOffset,
  clampCard,
  defaultCardSize,
  entityDomain,
  findSpot,
  firstRow,
} from './layout';

export const IDLE_SCREEN = 'idle';

export const NIGHT_SCREEN = 'night';

export const CARD_LIBRARY: readonly { kind: FrameCardKind; label: string; hint: string }[] = [
  { kind: 'needs', label: 'Needs you', hint: "What's waiting on you" },
  { kind: 'events', label: 'Events', hint: 'Today, then tomorrow' },
  { kind: 'calendar', label: 'Calendar', hint: 'Month, week and agenda' },
  { kind: 'todos', label: 'Todos', hint: 'Open ones, soonest first' },
  { kind: 'working', label: 'Working', hint: 'Agents and next crons' },
  { kind: 'weather-now', label: 'Weather', hint: 'Now, next hours or days' },
  { kind: 'clock', label: 'Clock', hint: 'Time and date' },
  { kind: 'server', label: 'Server', hint: "One of Beszel's systems" },
  { kind: 'containers', label: 'Busiest containers', hint: 'Across every server' },
];

export const CARD_LABELS: Readonly<Record<FrameCardKind, string>> = {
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

export const FRAME_ENTITY_KIND_LABELS: Readonly<Record<FrameEntityOption['kind'], string>> = {
  light: 'Light',
  switch: 'Switch',
  fan: 'Fan',
  climate: 'Climate',
  lock: 'Lock',
  cover: 'Cover',
  media: 'Media',
  scene: 'Scene',
  sensor: 'Sensor',
  binary_sensor: 'Sensor',
  camera: 'Camera',
  vacuum: 'Vacuum',
  alarm: 'Alarm',
  person: 'Person',
};

export const SCALES = [
  { id: 'compact', label: 'Compact' },
  { id: 'standard', label: 'Standard' },
  { id: 'large', label: 'Large' },
] as const;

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

const LIST_PRESETS = preset([4, 3], [5, 6], [6, 9]);

export const FRAME_ENTITY_PRESETS: Readonly<Record<string, Preset[]>> = {
  climate: preset([3, 2], [6, 2], [6, 5]),
  sensor: preset([3, 2], [5, 3]),
  light: preset([3, 2], [3, 4]),
};

export const FRAME_DEFAULT_ENTITY_PRESETS: readonly Preset[] = preset([3, 2], [4, 2]);

export const FRAME_KIND_PRESETS: Readonly<Record<Exclude<FrameCardKind, 'entity'>, Preset[]>> = {
  needs: LIST_PRESETS,
  events: LIST_PRESETS,
  calendar: preset([8, 6], [12, 7], [16, 9]),
  working: LIST_PRESETS,
  todos: LIST_PRESETS,
  clock: preset([3, 2], [5, 3], [8, 4]),
  'weather-now': preset([3, 2], [4, 3], [6, 6]),
  'weather-hourly': preset([8, 3], [10, 4], [16, 5]),
  'weather-daily': preset([8, 3], [10, 5], [16, 6]),
  camera: preset([3, 2], [6, 4], [10, 7]),
  server: preset([4, 3], [5, 4], [6, 5]),
  containers: preset([4, 3], [5, 4], [6, 6]),
};

export const cardPresets = (card: Pick<FrameCard, 'kind' | 'entity'>): Preset[] => {
  if (card.kind === 'entity') {
    const domain = entityDomain(card.entity ?? '');

    return [...(FRAME_ENTITY_PRESETS[domain] ?? FRAME_DEFAULT_ENTITY_PRESETS)];
  }

  return FRAME_KIND_PRESETS[card.kind];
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

const CLIMATE_LOOKS = { small: 'number', row: 'row', dial: 'dial' } as const;

const WEATHER_LOOKS = {
  small: 'weather-temp',
  medium: 'weather-condition',
  full: 'weather-details',
} as const;

const entityLook = (domain: string, size: CardSize): CardLook => {
  if (domain === 'climate') return `climate-${CLIMATE_LOOKS[climateVariant(size)]}`;

  if (domain === 'sensor') return sensorVariant(size) === 'graph' ? 'sensor-graph' : 'sensor-value';

  if (domain === 'light') return lightVariant(size) === 'bar' ? 'light-bar' : 'light-slider';

  return 'device';
};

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

export const cardVariant = (card: FrameCard & CardSize) => {
  const look = cardLook(card);

  if (look !== 'list') return LOOK_TEXT[look];

  return `About ${card.kind === 'containers' ? busyRows(card) : listRows(card.h)} rows`;
};

export const cardSizeHint = (card: FrameCard, screen: string) => {
  const look = cardLook(card);

  if (look.startsWith('camera')) {
    return `From 4 by 3 it plays live video while ${screen} is on screen.`;
  }

  if (look.startsWith('climate')) {
    return 'From 6 wide, minus and plus; from 5 by 4, a dial with its modes.';
  }

  if (look.startsWith('light')) return 'From 4 tall, a brightness bar beside it.';

  if (look.startsWith('sensor')) return 'From 5 wide, a graph of the last day.';

  if (look.startsWith('weather')) {
    return 'From 4 by 3, the condition, high and low; from 6 tall, details.';
  }

  if (look === 'calendar') {
    return 'Full month, week and agenda on the Android frame app; best at 16 by 9.';
  }

  if (look === 'list') return 'Taller shows more rows.';

  return undefined;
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

export const dragCard = (
  cards: readonly FrameCard[],
  card: FrameCard,
  { dx, dy }: { dx: number; dy: number },
  mode: GridEditMode,
  { idle, center }: { idle: boolean; center: boolean },
) => {
  const [x, y] = [Math.round(dx), Math.round(dy)];
  const top = firstRow(idle);

  if (!center) return clampCard(stepBox(card, { dx: x, dy: y }, mode, FRAME_GRID), top);

  const others = cards.filter((item) => item.id !== card.id);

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

export const addTab = (layout: FrameLayout): FrameLayout =>
  layout.tabs.length >= FRAME_TABS_MAX
    ? layout
    : {
        ...layout,
        tabs: [
          ...layout.tabs,
          { id: tabId(layout.tabs), title: 'New tab', areaChips: false, pages: [{ cards: [] }] },
        ],
      };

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

export type SystemName = { id: string; name: string };

export const cardName = (
  card: Pick<FrameCard, 'kind' | 'entity' | 'system'>,
  catalog: FrameEntityCatalog | undefined,
  labels: Readonly<Record<FrameCard['kind'], string>> = CARD_LABELS,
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

export const showingText = (layout: FrameLayout, screen: string | undefined) => {
  if (!screen || screen === IDLE_SCREEN) return 'photos';

  if (screen === NIGHT_SCREEN) return 'the night clock';

  return layout.tabs.find((tab) => tab.id === screen)?.title ?? 'a tab';
};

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

export const iconLabel = (name: FrameIconName) => FRAME_ICONS[name].label;

const termsOf = (name: FrameIconName) => [
  name.replaceAll('-', ' '),
  ...iconLabel(name).toLowerCase().split(', '),
];

const rankIcon = (name: FrameIconName, query: string) => {
  const terms = termsOf(name);

  if (terms.some((term) => term.startsWith(query))) return 0;

  if (terms.some((term) => term.split(' ').some((word) => word.startsWith(query)))) return 1;

  return terms.some((term) => term.includes(query)) ? 2 : undefined;
};

export const findIcons = (query: string): FrameIconName[] => {
  const words = query.trim().toLowerCase();

  if (!words) return [...FRAME_ICON_NAMES];

  return FRAME_ICON_NAMES.flatMap((name) => {
    const score = rankIcon(name, words);

    return score === undefined ? [] : [{ name, score }];
  })
    .sort((a, b) => a.score - b.score)
    .map(({ name }) => name);
};
