import { redirect } from '@tanstack/react-router';
import type { View } from '@visor/shared/views';
import type { searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';
import { createStore, useStore } from 'zustand';

import {
  readFilterPreferences,
  useFilterPreferences,
  writeFilterPreferences,
} from './filter-preferences';

// Search text lasts for this visit, kept here; filter choices survive reloads, kept only in the
// filter preferences.
const remembered = createStore<Partial<Record<string, Record<string, unknown>>>>()(() => ({}));

const keep = (key: string, value: Record<string, unknown>) => remembered.setState({ [key]: value });

/** Forgets every page's search text, as loading the app again does. */
export const forgetRememberedSearch = () => remembered.setState({}, true);

const own = (search: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(
    keys.flatMap((key) => (search[key] === undefined ? [] : [[key, search[key]]])),
  );

type Entered = { search: Record<string, unknown>; cause: 'enter' | 'stay' | 'preload' };

/**
 * The filters to bring back when a page is entered with none of its own, else undefined once it
 * remembers what it has now. `key` names what's remembered, like `/servers/$id` for every server.
 */
export const restoredSearch = (
  key: string,
  schema: ReturnType<typeof searchSchema>,
  { search, cause }: Entered,
) => {
  if (cause === 'preload') return undefined;

  const keys = Object.keys(schema.def.in.shape);
  const current = own(search, keys);
  const isText = (name: string) => name === 'q' || name === 'search';
  const textKeys = keys.filter(isText);
  const filterKeys = keys.filter((name) => !isText(name));
  const stored = { ...readFilterPreferences(key, filterKeys), ...remembered.getState()[key] };
  const saved = z.parse(schema, stored);

  if (cause === 'enter' && !Object.keys(current).length && saved && Object.keys(saved).length)
    return saved;

  keep(key, own(current, textKeys));
  writeFilterPreferences(key, own(current, filterKeys));

  return undefined;
};

/**
 * A list page's `beforeLoad`: coming back from elsewhere with none of its filters set brings the
 * last ones back, as opening an issue and returning would expect. Changes made on the page, like
 * clearing a filter, stay, since only entering restores.
 */
export const rememberSearch =
  (to: View['path'], schema: ReturnType<typeof searchSchema>) => (entered: Entered) => {
    const saved = restoredSearch(to, schema, entered);

    if (saved)
      throw redirect({ to, search: (previous) => ({ ...previous, ...saved }), replace: true });
  };

/** Transient search text is retained across navigation, not written to preferences. */
export const useRememberedState = (key: string, initial: string) => {
  const saved = useStore(remembered, (state) => state[key]?.value);

  return [
    typeof saved === 'string' ? saved : initial,
    (next: string) => keep(key, { value: next }),
  ] as const;
};

// What's stored is the source, so a filter chosen in another window shows here too.
export const useRememberedFilter = (key: string) => {
  const { value } = useFilterPreferences(key, ['value']);
  const chosen = Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [];

  const set = (next: readonly string[]) =>
    writeFilterPreferences(key, { value: next.length ? next : undefined });

  return [chosen, set] as const;
};
