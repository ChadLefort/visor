import { createContext } from 'react';

/** Edge inset set by the host (e.g. to keep tooltips clear of macOS window buttons). */
export const TooltipInset = createContext<number | undefined>(undefined);
