import { createContext } from 'react';

/**
 * Compares the working tree with a commit, by its id, where a chat's Git can show that comparison.
 * Code's Git, with no comparisons, has none, and its commit menus leave the item out.
 */
export const CompareWithWorkingTree = createContext<((id: string) => void) | undefined>(undefined);
