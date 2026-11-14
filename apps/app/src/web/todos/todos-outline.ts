import { hasFields, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

/**
 * One line of the list as it last showed: a group's or a day's heading, Today's "nothing due" line,
 * the Completed toggle, the empty page's line, or a row by its height in pixels. A row of 0 has no
 * height known yet and takes a title and a line of chips.
 */
export type OutlineLine =
  'today' | 'upcoming' | 'someday' | 'day' | 'nothing' | 'completed' | 'empty' | number;

type Outline = { lines: OutlineLine[] };

const NAMED = new Set<unknown>([
  'today',
  'upcoming',
  'someday',
  'day',
  'nothing',
  'completed',
  'empty',
]);

// Past this many lines the skeleton already runs well off the screen.
const MOST_LINES = 60;

const isLine = (value: unknown): value is OutlineLine =>
  NAMED.has(value) ||
  (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 2000);

/** Before the page has ever shown here: Today with a few rows, as a usual day has. */
const USUAL: OutlineLine[] = ['today', 0, 0, 0];

const outline = persistedStore<Outline>({
  key: 'visor:todos:outline',
  defaults: { lines: USUAL },
  accept: (value): value is Outline =>
    hasFields<Outline>(value, {
      lines: (field) => Array.isArray(field) && field.length > 0 && field.every(isLine),
    }),
});

export const useOutline = () => useStore(outline, (state) => state.lines);

// The list's lines in order: open groups' headings and rows, and Completed folded, as it loads.
const LINES =
  '.todo-group > h2, .todo-day > h3, .todo-group-empty, .todo-completed, .todos-empty, .todo-group:not(.todo-completed) .todo-row';

const lineOf = (element: Element): OutlineLine | undefined => {
  if (element.matches('.todo-row')) return Math.round(element.getBoundingClientRect().height);

  if (element.matches('h2')) {
    const group = element.parentElement?.getAttribute('data-group');

    return isLine(group) ? group : undefined;
  }

  if (element.matches('h3')) return 'day';

  if (element.matches('.todo-group-empty')) return 'nothing';

  return element.matches('.todo-completed') ? 'completed' : 'empty';
};

const read = (list: Element) =>
  [...list.querySelectorAll(LINES)]
    .map(lineOf)
    .filter((line) => line !== undefined)
    .slice(0, MOST_LINES);

/**
 * Keeps the list's outline on this device as its rows change size, so the next visit's skeleton
 * has its groups and rows. A ref for the loaded list.
 */
export const rememberOutline = (list: HTMLElement | null) => {
  if (!list) return;

  const observer = new ResizeObserver(() => {
    const lines = read(list);

    if (JSON.stringify(lines) !== JSON.stringify(outline.getState().lines))
      outline.setState({ lines });
  });

  observer.observe(list);

  return () => observer.disconnect();
};
