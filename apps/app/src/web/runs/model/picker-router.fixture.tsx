import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';

export const PickerRouter: FC<{ children: ReactNode }> = ({ children }) => {
  const [router] = useState(() =>
    createRouter({
      routeTree: createRootRoute(),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    }),
  );

  return <RouterContextProvider router={router}>{children}</RouterContextProvider>;
};
