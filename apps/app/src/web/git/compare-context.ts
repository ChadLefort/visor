import { createContext } from 'react';

/** Absent in Code's Git, which has no comparisons, so its commit menus leave the item out. */
export const CompareWithWorkingTree = createContext<((id: string) => void) | undefined>(undefined);
