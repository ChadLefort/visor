import { createContext, type ReactNode, useContext } from 'react';

/** Sidebar-toggle button provided by the workspace for full-window views without a top bar. */
export const NavigationSheet = createContext<ReactNode>(null);

export const useNavigationSheet = () => useContext(NavigationSheet);
