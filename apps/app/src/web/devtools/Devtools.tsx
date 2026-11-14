import { TanStackDevtools } from '@tanstack/react-devtools';
import { formDevtoolsPlugin } from '@tanstack/react-form-devtools';
import { pacerDevtoolsPlugin } from '@tanstack/react-pacer-devtools';
import { ReactQueryDevtoolsPanel } from '@tanstack/react-query-devtools';
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools';
import type { FC } from 'react';

/** Query, Router, Form and Pacer in one panel, loaded only by the dev server. */
export const Devtools: FC = () => (
  <TanStackDevtools
    // Its button sits over the composer's corner, so it stays hidden until the pointer finds it.
    config={{ hideUntilHover: true }}
    plugins={[
      { name: 'TanStack Query', render: <ReactQueryDevtoolsPanel /> },
      { name: 'TanStack Router', render: <TanStackRouterDevtoolsPanel /> },
      formDevtoolsPlugin(),
      pacerDevtoolsPlugin(),
    ]}
  />
);
