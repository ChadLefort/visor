import { createContext, type ReactNode, useContext } from 'react';

/**
 * The button that slides the sidebar in, for a full-window view without the top bar, like Code.
 * The workspace provides it and the view places it in its own toolbar.
 */
export const NavigationSheet = createContext<ReactNode>(null);

export const useNavigationSheet = () => useContext(NavigationSheet);
