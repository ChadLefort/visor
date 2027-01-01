import { createContext } from 'react';

type PeekActions = { close: () => void; open: (key: string) => void };

export const PeekContext = createContext<PeekActions>({ close: () => {}, open: () => {} });
