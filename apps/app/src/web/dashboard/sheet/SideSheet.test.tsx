import { describe, expect, it } from 'bun:test';

import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { SideSheet } from './SideSheet';

// Sheets close when the route changes, so they render inside a router.
const render = async (sheet: ReactNode) => {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => sheet }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  await router.load();

  return renderToStaticMarkup(<RouterProvider router={router} />);
};

describe('SideSheet server rendering', () => {
  it('does not access the browser or expose mobile-only controls during SSR', async () => {
    const html = await render(
      <SideSheet side="left" title="Tickets" icon={null}>
        {() => <p>Ticket list</p>}
      </SideSheet>,
    );

    expect(html).toBe('');
  });

  it('provides a labeled desktop focus-mode trigger without mounting closed sheet content', async () => {
    const html = await render(
      <SideSheet side="right" title="Run details" icon={null} availableOnDesktop>
        {() => <p>Run evidence</p>}
      </SideSheet>,
    );

    expect(html).toMatch(/<button\b[^>]*aria-label="Open run details"/);
    expect(html).not.toContain('Run evidence');
    expect(html).not.toContain('role="dialog"');
  });
});
