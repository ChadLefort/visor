import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

export const NavigationSheet = createContext<ReactNode>(null);

export const useNavigationSheet = () => useContext(NavigationSheet);
