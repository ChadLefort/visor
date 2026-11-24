import {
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

/** h and l move between data-vim-column lanes, like a board's grids of cards, keeping the row. */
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

// Frames around a whole page or dialog, which come after any pane as near.
const OUTER_FRAME = `aside, main, #main-content, ${MODAL}`;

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

const usable = (element: HTMLElement) =>
  visible(element) && !element.matches(':disabled, [aria-disabled="true"]');

/**
 * One area to move between: an element, or several sharing a data-vim-pane name that read as one,
 * like a conversation's header rows. `key`, the first, remembers what had focus there. `box` spans
 * the parts, which `parts` keeps apart: a move reaches the nearest one.
 */
type Pane = { key: HTMLElement; elements: HTMLElement[]; box: Box; parts: Box[] };

const paneFocus = new WeakMap<HTMLElement, HTMLElement>();
let lastMove: { from: HTMLElement; to: HTMLElement; direction: PaneDirection } | undefined;

// The pane, or the parts of one, a pane key landed in, which the rest of the page dims around.
let landed: readonly Element[] = [];

/**
 * Lifts the dim around the pane a pane key landed in, as you act, unless focus only moved inside
 * that pane.
 */
export const liftPane = (focus?: EventTarget | null) => {
  const light = focus instanceof Node ? lightNode(focus) : undefined;

  if (!landed.length || landed.some((element) => light && element.contains(light))) return;

  for (const element of landed) element.removeAttribute(VIM_ATTRIBUTE.landed);

  landed = [];
  document.documentElement.removeAttribute(VIM_ATTRIBUTE.dimmed);
};

/**
 * A list whose rows only take virtual focus, like the palette's results, is reached through the
 * field that drives it. While that field keeps focus, moves start from the list.
 */
let landing: EventTarget | undefined;

/** Whether this focus comes from a pane key, for a picker's prompt to start in normal mode. */
export const isPaneLanding = (target: EventTarget) => target === landing;

let drivenFrom: { field: HTMLElement; list: HTMLElement } | undefined;

const driverOf = (elements: readonly HTMLElement[]) =>
  elements.flatMap((element) =>
    element.id && element.matches('[role="listbox"], [role="grid"]')
      ? [...document.querySelectorAll<HTMLElement>(`[aria-controls~="${CSS.escape(element.id)}"]`)]
      : [],
  )[0];

// The row a widget like a grid or tree keeps focusable, as Tab would reach it.
const ROVING_ROW = ':is([role="row"], [role="treeitem"], [role="option"])[tabindex="0"]';

/**
 * Back where focus was, else a field's own spot, a view that scrolls, the open row, a widget's
 * focusable row or the first control, looking into components' shadow roots. A frame lands only on what's outside the panes it holds, and never on itself, so
 * main-content isn't a catch-all around a page's finer panes.
 */
const paneDestination = ({ key, elements }: Pane, held: readonly HTMLElement[]) => {
  const own = (element: HTMLElement) =>
    usable(element) &&
    !held.some((inner) => inner.contains(lightNode(element))) &&
    !(held.length && elements.includes(element));

  const previous = paneFocus.get(key);

  if (
    previous &&
    elements.some((element) => element.contains(lightNode(previous))) &&
    own(previous)
  )
    return previous;

  const inside = (selector: string) =>
    elements.flatMap((element) => queryDeep(element, selector)).find(own);

  // A Vim box is where focus lands in a pane, like the composer's, but not in a page or dialog.
  const page = elements.some((element) => element.matches(OUTER_FRAME));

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

// Whether a view between the pane and the page scrolls along this axis.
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

// How far ahead a pane is, if it's ahead at all: level with focus, unless `level` is off.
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

/**
 * Every pane showing, with a sidebar's lists kept together unless they're marked panes themselves.
 * While a dialog is open, its panes are the only ones, and the dialog is their frame.
 */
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

  const groups = new Map<string | HTMLElement, HTMLElement[]>();

  for (const element of elements) {
    const name = paneName(element) ?? element;

    groups.set(name, [...(groups.get(name) ?? []), element]);
  }

  return [...groups.values()].flatMap((group): Pane[] => {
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
  /** Panes ahead count whether or not they're level with focus. */
  anywhere?: boolean;
};

/**
 * The pane a move into origin came from, when this one goes back the other way, unless a pane now
 * sits between them, like a sidebar shown again after a move across the space it left.
 */
const paneBack = (origin: Pane, ahead: readonly Pane[], direction: PaneDirection) => {
  if (lastMove?.to !== origin.key || lastMove.direction !== OPPOSITE[direction]) return undefined;

  const { from } = lastMove;
  const back = ahead.find((pane) => pane.key === from);

  if (!back) return undefined;

  // A frame around origin, like the aside around the rail, isn't between, nor is a pane in origin.
  const between = (pane: Pane) =>
    pane !== back &&
    !holds(pane, origin) &&
    !holds(origin, pane) &&
    paneDistance(pane.box, back.box, direction, { nested: false, level: true }) !== undefined;

  return ahead.some(between) ? undefined : back;
};

// The panes a move from origin can land on, best first.
const moveCandidates = (move: Move) => {
  const { panes, frames, origin, bounds, point, direction } = move;

  const ahead = panes.flatMap((pane) => {
    if (pane === origin) return [];

    const reach = {
      nested: holds(pane, origin) || holds(origin, pane),
      level: !move.anywhere,
    };

    // A pane in parts, like a run's header and the conversation's heading, is as near as its
    // nearest part, rather than the space its parts span.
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

  // A page's or dialog's frame comes last, and another frame after a pane it holds as near, like a
  // section after its header; a feed beside an aside is still an area of its own.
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

// Focuses where a move lands in pane, if it holds focus there; a grid hands its focus on to a row.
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

/**
 * The best candidate that takes focus. When none does, a frame entered from outside with nothing of
 * its own, like main-content around a page narrower than the top bar, passes the move on to the
 * nearest pane it holds, level with focus or not.
 */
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

// The innermost pane holding focus, or the list a field that has it drives.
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

// Marks where a pane key landed for the page to dim around. A pane's own view it focused, like the
// transcript, shows no ring for that focus; the dim shows the way.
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

// Marks the pane focus landed in, which the panes around it dim for outside a dialog (a window isn't
// one), and tells a Vim field it's there, so it starts in normal mode as a Neovim window does.
const arrive = (pane: Pane, destination: HTMLElement) => {
  drivenFrom = pane.elements.some((element) => element.contains(destination))
    ? undefined
    : { field: destination, list: pane.key };

  liftPane();

  if (!pane.key.closest(KEY_OVERLAY)) dim(pane.elements, destination);

  destination.dispatchEvent(new Event('vimpanefocus', { bubbles: true }));
};

/**
 * Move between visible panes by layout, as Neovim's windows. Of panes as near as each other, the
 * one level with focus wins, and the pane just left comes first going back while nothing has come
 * between them. A pane holding others, like main-content around a page's header, is their frame:
 * moves from it start where focus is, and it comes after a pane it holds as near.
 */
export const focusPane = (target: Element, direction: PaneDirection) => {
  if (target.closest(POPOVER_LIST)) return false;

  // Through a component's shadow root, like the diff dialog's file tree.
  const light = lightNode(target);

  const dialog = light instanceof Element ? light.closest<HTMLElement>(MODAL) : null;

  const panes = panesOnScreen(dialog);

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

/**
 * Lands in the pane these elements are, or are part of, as a pane key would, like Space w c in the
 * conversation. Several elements of one pane can be a part of their own, like the run header apart
 * from the conversation's heading. Nothing happens when none is on screen.
 */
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

/**
 * What j and k scroll on a plain page like Settings: the nearest scrolling container, the main
 * content or the document. A pane in the page's flow, like a pull request's feed, scrolls with the
 * page, while a side pane like Chat details scrolls only itself. Views that scroll themselves
 * (data-vim-scroll) and dialogs keep the keys.
 */
export const pageScroller = (target: Element) => {
  if (target.closest(`${VIM_SELECTOR.scroll}, ${KEY_OVERLAY}`)) return;

  const side = target.closest('aside');

  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element !== document.body && element !== document.documentElement && scrolls(element))
      return element;

    if (element === side) return;
  }

  // Off every pane, as after a click on empty space, the main content still scrolls; a pane beside
  // it, like the docked terminal, leaves it alone.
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
