import {
  inBar,
  isVimPane,
  KEY_OVERLAY,
  lightNode,
  MODAL,
  PANE_SELECTOR,
  POPOVER_LIST,
  queryDeep,
  VIM_ATTRIBUTE,
  VIM_SELECTOR,
} from './dom';
import { deepActiveElement } from './keys';
import type { MotionKey } from './motions';
import { scrollDistance } from './scroll-distance';

export const visible = (element: HTMLElement) =>
  element.getClientRects().length > 0 &&
  getComputedStyle(element).visibility === 'visible' &&
  !element.closest('[inert], [hidden], [aria-hidden="true"]');

export const clamp = (index: number, length: number) => Math.min(Math.max(index, 0), length - 1);

export const moveAcrossColumns = (columns: Element, target: Element, motion: MotionKey) => {
  if (motion.motion !== 'left' && motion.motion !== 'right') return false;

  const lanes = [...columns.querySelectorAll<HTMLElement>(VIM_SELECTOR.column)].filter(visible);

  const lane = lanes.findIndex((item) => item.contains(target));
  const lanesAway = (motion.motion === 'right' ? 1 : -1) * (motion.count ?? 1);
  const next = lanes[clamp(lane + lanesAway, lanes.length)];

  const rowsIn = (item?: Element) => [
    ...(item?.querySelectorAll<HTMLElement>('[role="row"][data-key]') ?? []),
  ];

  const row = Math.max(
    0,
    rowsIn(lanes[lane]).findIndex((item) => item.contains(target)),
  );

  const nextRows = rowsIn(next);

  if (next && next !== lanes[lane]) (nextRows[Math.min(row, nextRows.length - 1)] ?? next).focus();

  return true;
};

type PaneDirection = 'left' | 'right' | 'up' | 'down';

const PAGE_FRAME = `main, #main-content, ${MODAL}`;
const OUTER_FRAME = `aside, ${PAGE_FRAME}`;

const OPPOSITE = {
  left: 'right',
  right: 'left',
  up: 'down',
  down: 'up',
} as const;

/** The name a pane shares with its other parts; React writes a bare data-vim-pane as "true". */
export const paneName = (element: Element) => {
  const name = element.getAttribute(VIM_ATTRIBUTE.pane);

  return name && name !== 'true' ? name : undefined;
};

// oxlint-disable-next-line visor/comments -- window panes can show the same page, each with parts named alike
export const sameTile = (a: Element, b: Element) =>
  a.closest(VIM_SELECTOR.tile) === b.closest(VIM_SELECTOR.tile);

export const usable = (element: HTMLElement) =>
  visible(element) && !element.matches(':disabled, [aria-disabled="true"]');

type Pane = { key: HTMLElement; elements: HTMLElement[]; box: Box; parts: Box[] };

const paneFocus = new WeakMap<HTMLElement, HTMLElement>();
let lastMove: { from: HTMLElement; to: HTMLElement; direction: PaneDirection } | undefined;

let landed: readonly Element[] = [];

export const liftPane = (focus?: EventTarget | null) => {
  const light = focus instanceof Node ? lightNode(focus) : undefined;

  if (!landed.length || landed.some((element) => light && element.contains(light))) return;

  for (const element of landed) element.removeAttribute(VIM_ATTRIBUTE.landed);

  landed = [];
  document.documentElement.removeAttribute(VIM_ATTRIBUTE.dimmed);
};

let landing: EventTarget | undefined;

export const isPaneLanding = (target: EventTarget) => target === landing;

// A list whose rows only take virtual focus (e.g. palette results) is reached via its controlling
// input; while that input keeps focus, pane moves start from the list.
let drivenFrom: { field: HTMLElement; list: HTMLElement } | undefined;

const driverOf = (elements: readonly HTMLElement[]) =>
  elements.flatMap((element) =>
    element.id && element.matches('[role="listbox"], [role="grid"]')
      ? [...document.querySelectorAll<HTMLElement>(`[aria-controls~="${CSS.escape(element.id)}"]`)]
      : [],
  )[0];

const ROVING_ROW = ':is([role="row"], [role="treeitem"], [role="option"])[tabindex="0"]';

const paneDestination = ({ key, elements }: Pane, held: readonly HTMLElement[]) => {
  const own = (element: HTMLElement) =>
    usable(element) &&
    !held.some((inner) => inner.contains(lightNode(element))) &&
    !(held.length && elements.includes(element));

  const inside = (selector: string) =>
    elements.flatMap((element) => queryDeep(element, selector)).find(own);

  const page = elements.some((element) => element.matches(PAGE_FRAME));
  const always = page ? undefined : inside(`[${VIM_ATTRIBUTE.paneFocus}="always"]`);

  if (always) return always;

  const previous = paneFocus.get(key);

  if (
    previous &&
    elements.some((element) => element.contains(lightNode(previous))) &&
    own(previous)
  ) {
    return previous;
  }

  return (
    (page ? undefined : inside(VIM_SELECTOR.paneFocus)) ??
    inside(`${VIM_SELECTOR.scroll}[tabindex]`) ??
    inside(`${VIM_SELECTOR.item}[aria-current="page"]`) ??
    inside(VIM_SELECTOR.item) ??
    inside(ROVING_ROW) ??
    (held.length ? undefined : elements.find((element) => element.hasAttribute('tabindex'))) ??
    inside('button, a[href], [tabindex="0"]') ??
    driverOf(elements)
  );
};

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

const inScroller = (pane: Element, axis: 'x' | 'y') => {
  for (let element = pane.parentElement; element; element = element.parentElement) {
    const [size, client, overflow] =
      axis === 'x'
        ? [element.scrollWidth, element.clientWidth, getComputedStyle(element).overflowX]
        : [element.scrollHeight, element.clientHeight, getComputedStyle(element).overflowY];

    if (size > client && ['auto', 'scroll'].includes(overflow)) return true;
  }

  return false;
};

/**
 * The part of a pane on screen, since a page scrolled past its main content keeps a sticky aside.
 * A pane in a view that scrolls, like a board's columns or a page in the main content, keeps its
 * size off screen along that view, so moves reach it and focus scrolls it into view.
 */
const onScreen = (pane: Element): Box | undefined => {
  const rect = pane.getBoundingClientRect();
  const sideways = inScroller(pane, 'x');
  const upright = inScroller(pane, 'y');
  const left = sideways ? rect.left : Math.max(rect.left, 0);
  const right = sideways ? rect.right : Math.min(rect.right, innerWidth);
  const top = upright ? rect.top : Math.max(rect.top, 0);
  const bottom = upright ? rect.bottom : Math.min(rect.bottom, innerHeight);

  return left < right && top < bottom ? { left, right, top, bottom } : undefined;
};

type Reach = { nested: boolean; level: boolean };

const paneDistance = (from: Box, to: Box, direction: PaneDirection, { nested, level }: Reach) => {
  const horizontal = direction === 'left' || direction === 'right';
  const forward = direction === 'right' || direction === 'down';
  const start = horizontal ? 'left' : 'top';
  const end = horizontal ? 'right' : 'bottom';
  const acrossStart = horizontal ? 'top' : 'left';
  const acrossEnd = horizontal ? 'bottom' : 'right';
  const gap = forward ? to[start] - from[end] : from[start] - to[end];

  const overlap =
    Math.min(from[acrossEnd], to[acrossEnd]) - Math.max(from[acrossStart], to[acrossStart]);

  if (level && overlap <= 0) return;

  if (gap >= -1) return Math.max(0, gap);

  // A details sidebar may live inside main-content rather than beside it in the DOM.
  if (!nested) return;

  const along = (to[start] + to[end] - from[start] - from[end]) / 2;

  const across = (to[acrossStart] + to[acrossEnd] - from[acrossStart] - from[acrossEnd]) / 2;

  return (forward ? along > 0 : along < 0) && Math.abs(along) > Math.abs(across)
    ? Math.abs(along)
    : undefined;
};

const union = (boxes: readonly Box[]): Box => ({
  left: Math.min(...boxes.map((box) => box.left)),
  right: Math.max(...boxes.map((box) => box.right)),
  top: Math.min(...boxes.map((box) => box.top)),
  bottom: Math.max(...boxes.map((box) => box.bottom)),
});

const panesOnScreen = (dialog: HTMLElement | null) => {
  const elements = [
    ...(dialog ? [dialog] : []),
    ...(dialog ?? document).querySelectorAll<HTMLElement>(PANE_SELECTOR),
  ].filter(
    (pane) =>
      visible(pane) &&
      (pane === dialog || isVimPane(pane)) &&
      (dialog
        ? pane.parentElement?.closest(MODAL) === dialog || pane === dialog
        : !pane.closest(KEY_OVERLAY)),
  );

  const groups: HTMLElement[][] = [];

  for (const element of elements) {
    const name = paneName(element);

    const group =
      name &&
      groups.find(([first]) => first && paneName(first) === name && sameTile(first, element));

    if (group) group.push(element);
    else groups.push([element]);
  }

  return groups.flatMap((group): Pane[] => {
    const boxes = group.flatMap((element) => onScreen(element) ?? []);
    const [key] = group;

    return key && boxes.length ? [{ key, elements: group, box: union(boxes), parts: boxes }] : [];
  });
};

const holds = (outer: Pane, inner: Pane) =>
  outer.elements.some((element) =>
    inner.elements.some((other) => element !== other && element.contains(other)),
  );

const depth = (element: Element) => {
  let count = 0;

  for (let parent = element.parentElement; parent; parent = parent.parentElement) count += 1;

  return count;
};

const across = (box: Box, point: Box, direction: PaneDirection) => {
  const [start, end] =
    direction === 'left' || direction === 'right'
      ? (['top', 'bottom'] as const)
      : (['left', 'right'] as const);

  const middle = (point[start] + point[end]) / 2;

  return Math.max(0, box[start] - middle, middle - box[end]);
};

type Move = {
  panes: Pane[];
  frames: Set<Pane>;
  origin: Pane;
  bounds: Box;
  point: Box | undefined;
  direction: PaneDirection;
  anywhere?: boolean;
};

const paneBack = (origin: Pane, ahead: readonly Pane[], direction: PaneDirection) => {
  if (lastMove?.to !== origin.key || lastMove.direction !== OPPOSITE[direction]) return undefined;

  const { from } = lastMove;
  const back = ahead.find((pane) => pane.key === from);

  if (!back) return undefined;

  const between = (pane: Pane) =>
    pane !== back &&
    !holds(pane, origin) &&
    !holds(origin, pane) &&
    paneDistance(pane.box, back.box, direction, { nested: false, level: true }) !== undefined;

  return ahead.some(between) ? undefined : back;
};

const moveCandidates = (move: Move) => {
  const { panes, frames, origin, bounds, point, direction } = move;

  const ahead = panes.flatMap((pane) => {
    if (pane === origin) return [];

    const reach = {
      nested: holds(pane, origin) || holds(origin, pane),
      level: !move.anywhere,
    };

    const [nearest] = pane.parts
      .flatMap((part) => {
        const distance = paneDistance(bounds, part, direction, reach);

        return distance === undefined
          ? []
          : [{ distance, offset: across(part, point ?? bounds, direction) }];
      })
      .sort((a, b) => a.distance - b.distance || a.offset - b.offset);

    return nearest ? [{ pane, ...nearest }] : [];
  });

  const back = paneBack(
    origin,
    ahead.map(({ pane }) => pane),
    direction,
  );

  const candidates = ahead.map(({ pane, distance, offset }) => ({
    pane,
    rank: pane === back ? -1 : Math.floor(distance / 16),
    offset,
  }));

  const frame = ({ pane, rank }: (typeof candidates)[number]) =>
    frames.has(pane) && pane.key.matches(OUTER_FRAME)
      ? 2
      : candidates.some((other) => other.rank === rank && holds(pane, other.pane))
        ? 1
        : 0;

  return candidates
    .map((candidate) => ({ ...candidate, frame: frame(candidate) }))
    .sort((a, b) => a.rank - b.rank || a.frame - b.frame || a.offset - b.offset)
    .map(({ pane }) => pane);
};

// Focus may move to a descendant (e.g. a grid forwarding focus to its active row).
const landIn = (pane: Pane, panes: readonly Pane[]) => {
  const held = panes.flatMap((other) =>
    other !== pane && holds(pane, other) ? other.elements : [],
  );

  const destination = paneDestination(pane, held);

  if (!destination) return;

  landing = destination;
  destination.focus();
  landing = undefined;

  const focused = deepActiveElement();

  return focused && destination.contains(focused) ? destination : undefined;
};

const land = (move: Move): { pane: Pane; destination: HTMLElement } | undefined => {
  const candidates = moveCandidates(move);

  for (const pane of candidates) {
    const destination = landIn(pane, move.panes);

    if (destination) return { pane, destination };
  }

  if (move.anywhere) return undefined;

  for (const pane of candidates) {
    if (!move.frames.has(pane) || holds(pane, move.origin)) continue;

    const inner = land({
      ...move,
      panes: move.panes.filter((other) => holds(pane, other)),
      anywhere: true,
    });

    if (inner) return inner;
  }

  return undefined;
};

const paneHolding = (panes: readonly Pane[], target: Element) => {
  const light = lightNode(target);
  const placeIn = (pane: Pane) => pane.elements.find((element) => element.contains(light));
  const driven = drivenFrom?.field === target ? drivenFrom.list : undefined;

  return (
    panes.find((pane) => driven && pane.key === driven) ??
    panes
      .filter((pane) => placeIn(pane))
      .sort((a, b) => depth(placeIn(b) ?? b.key) - depth(placeIn(a) ?? a.key))[0]
  );
};

const dim = (elements: readonly HTMLElement[], destination: HTMLElement) => {
  landed = elements;

  for (const element of elements) element.setAttribute(VIM_ATTRIBUTE.landed, '');

  document.documentElement.setAttribute(VIM_ATTRIBUTE.dimmed, '');

  if (!destination.matches(VIM_SELECTOR.scroll) && !isVimPane(destination)) return;

  destination.setAttribute(VIM_ATTRIBUTE.quiet, '');
  destination.addEventListener('blur', () => destination.removeAttribute(VIM_ATTRIBUTE.quiet), {
    once: true,
  });
};

const arrive = (pane: Pane, destination: HTMLElement) => {
  drivenFrom = pane.elements.some((element) => element.contains(destination))
    ? undefined
    : { field: destination, list: pane.key };

  liftPane();

  if (!pane.key.closest(KEY_OVERLAY)) dim(pane.elements, destination);

  destination.dispatchEvent(new Event('vimpanefocus', { bubbles: true }));
};

export const focusPane = (target: Element, direction: PaneDirection) => {
  if (target.closest(POPOVER_LIST)) return false;

  const light = lightNode(target);

  const dialog = light instanceof Element ? light.closest<HTMLElement>(MODAL) : null;

  const sideways = direction === 'left' || direction === 'right';

  // oxlint-disable-next-line visor/comments -- Ctrl+K and Ctrl+J are the shell's own keys, to cut a line and to press Enter
  const bars = sideways || !target.closest(VIM_SELECTOR.terminal);
  const panes = panesOnScreen(dialog).filter(({ key }) => bars || !inBar(key));

  const frames = new Set(panes.filter((pane) => panes.some((other) => holds(pane, other))));

  const from = paneHolding(panes, target);

  const origin =
    from ?? panes.find((pane) => pane.key === dialog || pane.key.id === 'main-content');

  const point = onScreen(target);
  const bounds = origin && ((frames.has(origin) && point) || origin.box);

  if (!origin || !bounds) return false;

  const landed = land({ panes, frames, origin, bounds, point, direction });

  if (!landed) return false;

  const { pane, destination } = landed;

  if (from && target instanceof HTMLElement) paneFocus.set(from.key, target);

  lastMove = { from: origin.key, to: pane.key, direction };
  arrive(pane, destination);

  return true;
};

export const jumpToPane = (elements: readonly HTMLElement[]) => {
  const panes = panesOnScreen(null);
  const whole = panes.find((pane) => pane.elements.some((element) => elements.includes(element)));

  if (!whole) return false;

  const target = deepActiveElement();
  const from = target && paneHolding(panes, target);

  const part = {
    ...whole,
    elements: whole.elements.filter((element) => elements.includes(element)),
  };

  const destination = landIn(part, panes);

  if (!destination) return false;

  if (from && target instanceof HTMLElement) paneFocus.set(from.key, target);

  lastMove = undefined;
  arrive(part, destination);

  return true;
};

const scrolls = (element: Element) =>
  element.scrollHeight > element.clientHeight &&
  ['auto', 'scroll'].includes(getComputedStyle(element).overflowY);

export const pageScroller = (target: Element) => {
  if (target.closest(`${VIM_SELECTOR.scroll}, ${KEY_OVERLAY}`)) return;

  const side = target.closest('aside');

  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element !== document.body && element !== document.documentElement && scrolls(element)) {
      return element;
    }

    if (element === side) return;
  }

  const main = target.closest(VIM_SELECTOR.pane) ? null : document.getElementById('main-content');

  if (main && scrolls(main)) return main;

  const page = document.scrollingElement;

  return page && page.scrollHeight > page.clientHeight ? page : undefined;
};

export const scrollPage = (scroller: Element, { motion, count = 1 }: MotionKey) => {
  const height = Math.min(scroller.clientHeight, innerHeight);

  const distance: Partial<Record<MotionKey['motion'], number>> = {
    down: scrollDistance('scroll-line-down', height) * count,
    up: scrollDistance('scroll-line-up', height) * count,
    'half-down': scrollDistance('scroll-half-down', height),
    'half-up': scrollDistance('scroll-half-up', height),
    'page-down': scrollDistance('scroll-page-down', height),
    'page-up': scrollDistance('scroll-page-up', height),
  };

  if (motion === 'first' || motion === 'last') {
    scroller.scrollTo({ top: motion === 'first' ? 0 : scroller.scrollHeight });

    return true;
  }

  const top = distance[motion];

  if (top === undefined) return false;

  scroller.scrollBy({ top });

  return true;
};
