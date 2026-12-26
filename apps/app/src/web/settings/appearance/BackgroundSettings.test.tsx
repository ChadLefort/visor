/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { BackgroundStatus } from '@visor/shared/background/background';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';
import { BackgroundSettings } from './BackgroundSettings';

const renderBackground = async (status: BackgroundStatus) => {
  const restarts: unknown[] = [];
  const kept: unknown[] = [];

  const view = await renderWebComponent(<BackgroundSettings />, {
    desktop: fakeDesktopBridge({ restartBackend: (options) => restarts.push(options) }),
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/background') return Response.json(status);

      if (pathname !== '/api/background/environment') return undefined;

      const { keep } = (await request.json()) as { keep: boolean };

      kept.push(keep);

      return Response.json({ ...status, keepEnvironment: keep });
    },
  });

  return { ...view, restarts, kept };
};

it('says by name what changed in the shell since the backend started, and restarts it', async () => {
  const { user, restarts } = await renderBackground({
    available: true,
    enabled: false,
    environment: { changes: { added: ['JIRA_API_TOKEN'], removed: [], changed: ['PATH'] } },
  });

  expect(
    await screen.findByText(
      'Your shell environment changed since the backend started (added JIRA_API_TOKEN; changed PATH). Restart the backend to apply it.',
    ),
  ).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Restart backend' }));
  expect(restarts).toHaveLength(1);
});

it("says when the shell couldn't be read, so the backend runs with an earlier read", async () => {
  const { user, restarts } = await renderBackground({
    available: true,
    enabled: false,
    environment: { unread: 'timed out' },
  });

  expect(
    await screen.findByText(
      "Visor couldn't read your shell environment because it took longer than 15 seconds, so the backend uses the one from an earlier launch. Fix your shell profile, then restart the backend.",
    ),
  ).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Restart backend' }));
  expect(restarts).toHaveLength(1);
});

it('says nothing about the shell when nothing changed', async () => {
  await renderBackground({ available: true, enabled: true });

  expect(await screen.findByText('Start Visor when you log in')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Restart backend' })).toBeNull();
});

it('turns off starting with the last environment, which only the Mac app offers', async () => {
  const { user, kept } = await renderBackground({
    available: true,
    enabled: false,
    keepEnvironment: true,
  });

  const toggle = await screen.findByRole('switch', {
    name: /Start with the environment from the last launch/,
  });

  expect((toggle as HTMLInputElement).checked).toBe(true);
  await user.click(toggle);
  expect(kept).toEqual([false]);
});

it("doesn't offer the switch where there's no copy to keep", async () => {
  await renderBackground({ available: true, enabled: false });

  expect(await screen.findByText('Start Visor when you log in')).toBeTruthy();
  expect(screen.queryByText('Start with the environment from the last launch')).toBeNull();
});

it('is offered only where the backend keeps running after the app quits', async () => {
  const settings = fakeSettings();

  for (const background of [true, false]) {
    const page = await renderSettings(
      '/settings',
      (request) =>
        new URL(request.url).pathname === '/api/background'
          ? Response.json({ available: true, enabled: false })
          : settings.handleRequest(request),
      undefined,
      {
        restartBackend: () => {},
        capabilities: { notifications: false, windowLook: false, frame: false, background },
      },
    );

    await screen.findByRole('link', { name: 'Appearance' });

    expect(screen.queryAllByRole('link', { name: 'Background' })).toHaveLength(background ? 1 : 0);
    page.unmount();
  }
});
