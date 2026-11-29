import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

const FiltersSchema = z.object({
  lists: z.record(z.string(), z.record(z.string(), z.unknown())),
});

const isText = (value: unknown) => typeof value === 'string' && value.length <= 200;

// One choice or a list of them. An empty one can be a choice, like Unassigned among people.
const validValue = (value: unknown) =>
  Array.isArray(value)
    ? value.length > 0 && value.length <= 50 && value.every(isText)
    : isText(value);

// Storage is local to the instance's origin, including when it is opened in another instance's
// frame.
export const filters = persistedStore<z.infer<typeof FiltersSchema>>({
  key: 'visor:router:filters',
  defaults: { lists: {} },
  schema: z.partial(FiltersSchema),
});

const NONE: Record<string, unknown> = {};

const allowed = (values: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(keys.flatMap((key) => (validValue(values[key]) ? [[key, values[key]]] : [])));

export const readFilterPreferences = (name: string, keys: readonly string[]) =>
  allowed(filters.getState().lists[name] ?? NONE, keys);

export const useFilterPreferences = (name: string, keys: readonly string[]) =>
  allowed(
    useStore(filters, (state) => state.lists[name] ?? NONE),
    keys,
  );

/** Without storage, as in private browsing, the choice still lasts for the page. */
export const writeFilterPreferences = (name: string, values: Record<string, unknown>) =>
  filters.setState(({ lists }) => ({ lists: { ...lists, [name]: values } }));
