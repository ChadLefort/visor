import { createContext, type ReactNode } from 'react';

/** Controls a host puts at the end of the diff's toolbar, mirroring Files at the start. */
export const ToolbarEnd = createContext<ReactNode>(null);
