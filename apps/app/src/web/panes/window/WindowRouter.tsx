import { RouterContextProvider, useRouter } from '@tanstack/react-router';
import { useLayoutEffect } from 'react';
import type { ReactNode } from 'react';

import { paneWindow, usePaneWindow } from './pane-window';

export const WindowRouter = ({ children }: { children: ReactNode }) => {
  const own = useRouter();
  const pane = usePaneWindow(({ split, away }) => (away ? undefined : split?.router));

  useLayoutEffect(() => {
    paneWindow.setState({ appRouter: own });
  }, [own]);

  return <RouterContextProvider router={pane ?? own}>{children}</RouterContextProvider>;
};
