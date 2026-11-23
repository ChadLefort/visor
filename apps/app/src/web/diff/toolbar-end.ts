import { createContext, type ReactNode } from 'react';

/**
 * Controls a host puts at the end of the toolbar of whichever diff it shows, like the Git window's
 * toggle for the panel beside it, mirroring Files at the start.
 */
export const ToolbarEnd = createContext<ReactNode>(null);
