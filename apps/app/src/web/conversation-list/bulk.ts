import { createContext } from 'react';
import type { MouseEvent } from 'react';

export type BulkRequest = {
  event: MouseEvent<HTMLElement>;
  keys: readonly string[];
  current: string;
};

/**
 * The app's one bulk host: it opens the menu for a list's picked rows and owns what that menu does,
 * saying in a toast when an action fails.
 */
export const BulkMenu = createContext<{ open: (request: BulkRequest) => void } | undefined>(
  undefined,
);
