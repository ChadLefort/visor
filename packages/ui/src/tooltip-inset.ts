import { createContext } from 'react';

/**
 * How far tooltips keep from the window's edges. The host sets it where something of its own sits
 * over the page, like the Mac app's window buttons, so a tooltip opens clear of them.
 */
export const TooltipInset = createContext<number | undefined>(undefined);
