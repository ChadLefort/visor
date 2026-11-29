import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

// Past this many lines the skeleton already runs well off the screen.
const MOST_LINES = 60;

const LineSchema = z.union([
  z.enum(['today', 'upcoming', 'someday', 'day', 'nothing', 'completed', 'empty']),
  z.int().check(z.nonnegative(), z.lt(2000)),
]);

export type OutlineLine = z.infer<typeof LineSchema>;

const OutlineSchema = z.object({ lines: z.array(LineSchema).check(z.minLength(1)) });

const USUAL: OutlineLine[] = ['today', 0, 0, 0];

const outline = persistedStore<z.infer<typeof OutlineSchema>>({
  key: 'visor:todos:outline',
  defaults: { lines: USUAL },
  schema: z.partial(OutlineSchema),
});

export const useOutline = () => useStore(outline, (state) => state.lines);

const LINES =
  '.todo-group > h2, .todo-day > h3, .todo-group-empty, .todo-completed, .todos-empty, .todo-group:not(.todo-completed) .todo-row';

const lineOf = (element: Element): OutlineLine | undefined => {
  if (element.matches('.todo-row')) return Math.round(element.getBoundingClientRect().height);

  if (element.matches('h2')) {
    const group = element.parentElement?.getAttribute('data-group');

    const line = z.safeParse(LineSchema, group);

    return line.success ? line.data : undefined;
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

export const rememberOutline = (list: HTMLElement | null) => {
  if (!list) return;

  const observer = new ResizeObserver(() => {
    const lines = read(list);

    if (JSON.stringify(lines) !== JSON.stringify(outline.getState().lines)) {
      outline.setState({ lines });
    }
  });

  observer.observe(list);

  return () => observer.disconnect();
};
