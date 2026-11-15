import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import { type FC, type ReactNode, useState } from 'react';

/** A router for a picker shown on its own, so its link to Settings has somewhere to point. */
export const PickerRouter: FC<{ children: ReactNode }> = ({ children }) => {
  const [router] = useState(() =>
    createRouter({
      routeTree: createRootRoute(),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    }),
  );

  return <RouterContextProvider router={router}>{children}</RouterContextProvider>;
};
