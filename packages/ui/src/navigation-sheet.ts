import { createContext, type ReactNode, useContext } from 'react';

export const NavigationSheet = createContext<ReactNode>(null);

export const useNavigationSheet = () => useContext(NavigationSheet);
