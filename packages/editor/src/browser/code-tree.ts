import { createContext } from 'react';

/**
 * Code's file tree, for a view in a tab that lists files of its own, so its Files button toggles
 * that one tree rather than a second.
 */
export const CodeTreeContext = createContext<{ shown: boolean; toggle: () => void } | null>(null);
