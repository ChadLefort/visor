/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';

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

test('an instance is offline only in the menu, which checks again each time it opens', async () => {
  const tower = 'https://tower.example.com';
  let online: boolean | undefined = false;
  let held = Promise.resolve();

  const { user } = await renderWebComponent(<InstanceSwitcher />, {
    desktop: fakeDesktopBridge({
      instances: [
        { name: 'This Mac', url: location.origin },
        { name: 'Tower', url: tower },
      ],
    }),
    handleRequest: async ({ url }) => {
      const { pathname } = new URL(url);

      if (pathname === '/api/link/now') return Response.json([]);

      if (pathname !== '/api/instances/status') return undefined;

      await held;

      return online === undefined
        ? Response.json({ error: 'Status check unavailable.' }, { status: 500 })
        : Response.json({ [tower]: online });
    },
  });

  const openMenu = async () =>
    user.click(await screen.findByRole('button', { name: 'Instance: This Mac. Switch' }));

  const closeMenu = async () => {
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  };

  const towerIs = (status: string) => screen.findByLabelText(`Tower, ${status}`);

  await openMenu();
  await towerIs('Offline');
  await closeMenu();
  expect(document.body.textContent).not.toContain('Offline');

  const release = Promise.withResolvers<void>();

  held = release.promise;
  online = true;
  await openMenu();
  await towerIs('Checking');
  release.resolve();
  await towerIs('Online');
  await closeMenu();

  online = undefined;
  await openMenu();
  await towerIs('Offline');
});
