/** @vitest-environment happy-dom */
import { test } from 'bun:test';

import { act, screen } from '@testing-library/react';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import type { DesktopInstance } from '~/desktop/interactions';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { InstanceSwitcher } from './InstanceSwitcher';

test("the Mac app's switcher lists an instance as soon as the window hears it joined", async () => {
  const listeners = new Set<(instances: readonly DesktopInstance[]) => void>();

  const bridge = fakeDesktopBridge({
    instances: [{ name: 'This Mac', url: location.origin }],
    onInstances: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  });

  await renderWebComponent(<InstanceSwitcher />, {
    desktop: bridge,
    handleRequest: ({ url }) => {
      const { pathname } = new URL(url);

      if (pathname === '/api/instances/status') return Response.json({});

      if (pathname === '/api/link/now') return Response.json([]);

      return undefined;
    },
  });

  act(() => {
    bridge.instances = [
      ...bridge.instances,
      { name: 'Mac M1', url: 'https://visor-m1.local:3141' },
    ];

    for (const listener of listeners) listener(bridge.instances);
  });
  await screen.findByRole('button', { name: 'Instance: This Mac. Switch' });
});
