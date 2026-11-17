import { createContext, useContext } from 'react';
import type { PressEvent } from 'react-aria-components';

import { openIn } from './store';

/** The list a row sits in, so a plain press can leave just that row selected. */
export const ListContext = createContext<string | undefined>(undefined);

/** The open page's row, by key, for rows that show something about it, like a run under its own. */
export const OpenRowContext = createContext('');

/**
 * A row's own press, after React Aria has picked it: a plain one opens the row, as a click always
 * has, while Shift and Cmd or Ctrl only change what's picked.
 */
export const useRowPress = (key: string, open: (key: string) => void) => {
  const list = useContext(ListContext);

  return (event: PressEvent) => {
    if (event.shiftKey || event.ctrlKey || event.metaKey) return;

    if (list) openIn(list, key);

    open(key);
  };
};

/**
 * React Aria passes a row only its data and label attributes, so the open page's row marks itself
 * with `aria-current`, which screen readers and Vim's way back into a list both read.
 */
export const currentRow = (current: boolean) => (row: HTMLElement | null) => {
  if (current) row?.setAttribute('aria-current', 'page');
  else row?.removeAttribute('aria-current');
};
