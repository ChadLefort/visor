import { createContext, useContext } from 'react';
import type { PressEvent } from 'react-aria-components';

import { openIn } from './store';

export const ListContext = createContext<string | undefined>(undefined);

export const OpenRowContext = createContext('');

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
