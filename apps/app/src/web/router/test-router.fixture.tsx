import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import type { FC, ReactNode } from 'react';

export const WithRouter: FC<{ children: ReactNode }> = ({ children }) => (
  <RouterContextProvider
    router={createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })}
  >
    {children}
  </RouterContextProvider>
);
