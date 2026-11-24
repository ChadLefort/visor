import { createContext } from 'react';

export const CompareWithWorkingTree = createContext<((id: string) => void) | undefined>(undefined);
