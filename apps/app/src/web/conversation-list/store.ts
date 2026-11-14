import type { Key, Selection } from 'react-aria-components';
import { createStore, useStore } from 'zustand';

/**
 * The rows picked in one conversation list. React Aria works out each pick, range and toggle; this
 * keeps only which list holds them, so picking in one list lets go of another's, and whether the
 * pick is just the row a plain press opened.
 */
export type ListSelection = { list?: string; keys: Selection; opened: boolean };

const EMPTY: Selection = new Set<Key>();
const NONE: ListSelection = { keys: EMPTY, opened: false };
const selection = createStore<ListSelection>()(() => NONE);

const isOnly = (keys: Selection, key: Key) => keys !== 'all' && keys.size === 1 && keys.has(key);

/**
 * What a list shows as selected: its own picks, or the row a plain press opened while that row is
 * still the open page. Once the page moves on some other way, the opened row is let go.
 */
export const shownSelection = (state: ListSelection, list: string, current: string): Selection => {
  if (state.list !== list) return EMPTY;

  if (state.opened && !isOnly(state.keys, current)) return EMPTY;

  return state.keys;
};

export const readSelection = () => selection.getState();

export const selectIn = (list: string, keys: Selection) =>
  selection.setState({ list, keys, opened: false }, true);

/**
 * A plain press opens its row and leaves just it selected, as Finder and Mail do, so Cmd and Shift
 * go on from the open row. React Aria's own pick is kept for its anchor; a tap toggles instead, so
 * it's replaced.
 */
export const openIn = (list: string, key: Key) => {
  const state = selection.getState();
  const keys = state.list === list && isOnly(state.keys, key) ? state.keys : new Set([key]);

  selection.setState({ list, keys, opened: true }, true);
};

export const clearSelection = () => {
  if (selection.getState() !== NONE) selection.setState(NONE, true);
};

export const deselect = (key: Key) => {
  const state = selection.getState();

  if (state.keys === 'all' || !state.keys.has(key)) return;

  const keys = new Set(state.keys);

  keys.delete(key);
  selection.setState({ ...state, keys }, true);
};

export const useListSelection = (list: string, current: string) => {
  const state = useStore(selection, (value) => (value.list === list ? value : NONE));

  return { keys: shownSelection(state, list, current), opened: state.opened };
};
