import { createContext } from 'react';
import type { MouseEvent } from 'react';

export type BulkRequest = {
  event: MouseEvent<HTMLElement>;
  keys: readonly string[];
};

export const BulkMenu = createContext<{ open: (request: BulkRequest) => void } | undefined>(
  undefined,
);
