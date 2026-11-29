import { createContext } from 'react';

export const PathRevealContext = createContext<((path: string) => void) | undefined>(undefined);
