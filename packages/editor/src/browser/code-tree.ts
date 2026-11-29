import { createContext } from 'react';

export const CodeTreeContext = createContext<{ shown: boolean; toggle: () => void } | null>(null);
