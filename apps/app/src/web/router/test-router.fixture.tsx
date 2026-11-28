import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import type { FC, ReactNode } from 'react';

/** A router at `/` for a test that renders part of a page outside the app's routes. */
export const WithRouter: FC<{ children: ReactNode }> = ({ children }) => (
  <RouterContextProvider
    router={createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })}
  >
    {children}
  </RouterContextProvider>
);
