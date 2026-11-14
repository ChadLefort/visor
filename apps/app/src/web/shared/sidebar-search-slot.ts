import { createContext } from 'react';

/** Where a view's search goes when the sidebar gives it a place, and in the list when not. */
export const SidebarSearchSlot = createContext<HTMLElement | null>(null);
