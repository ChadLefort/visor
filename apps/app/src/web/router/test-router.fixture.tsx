import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';

export const WithRouter: FC<{ children: ReactNode }> = ({ children }) => {
  const [router] = useState(() =>
    createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() }),
  );

  return <RouterContextProvider router={router}>{children}</RouterContextProvider>;
};
