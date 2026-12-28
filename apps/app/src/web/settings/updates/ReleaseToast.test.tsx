/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { testQueryClient } from '@visor/testing/render.fixture';
import { toastQueue } from '@visor/ui/toasts/toast';
import { Toasts } from '@visor/ui/toasts/Toasts';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { SETTINGS_KEY } from '../data';
import { settingsFixture } from '../fixtures.test-utils';
import { settingsDashboard } from '../Settings.fixture';
import { awaitedOutcome } from './awaited-outcome';
import { ReleaseToast } from './ReleaseToast';

afterEach(() => act(() => toastQueue.clear()));

const release = (version: string) => ({
  title: `Version ${version} is out`,
  url: `https://github.com/ChadLefort/visor/releases/tag/v${version}`,
});

type Offer = { update?: 'one' | 'all'; setupComplete?: boolean; ends?: boolean };

const open = async (version: string, { update, setupComplete = true, ends = true }: Offer = {}) => {
  const queryClient = testQueryClient();
  const started: string[] = [];

  const page = await renderWebComponent(
    <>
      <ReleaseToast />
      <Toasts />
    </>,
    {
      queryClient,
      handleRequest: (request) => {
        const { pathname } = new URL(request.url);

        if (pathname === '/api/session') {
          return Response.json({
            authenticated: true,
            requiresAuth: true,
            owner: { id: '1', username: 'chell', name: 'Chell' },
          });
        }

        if (pathname === '/api/dashboard') {
          return Response.json({
            ...settingsDashboard,
            newRelease: { ...release(version), update },
          });
        }

        if (pathname === '/api/settings') {
          return Response.json({
            ...settingsFixture,
            settings: { ...settingsFixture.settings, setupComplete },
          });
        }

        if (pathname === '/api/updates') {
          started.push(request.method);

          return Response.json({
            running: request.method === 'POST' || !ends,
            summary: {
              complete: true,
              title: 'Update successful',
              detail: 'Every instance is on it.',
            },
            machines: [],
          });
        }
      },
    },
  );

  await waitFor(() => {
    expect(queryClient.getQueryData(DASHBOARD_KEY)).toBeDefined();
    expect(queryClient.getQueryData(SETTINGS_KEY)).toBeDefined();
  });

  return { ...page, started };
};

const announced = (version: string) =>
  screen.findByRole('alertdialog', { name: release(version).title });

it('names a new version once, and the next one again', async () => {
  const first = await open('0.2.0');

  fireEvent.click(await within(await announced('0.2.0')).findByRole('button', { name: 'Close' }));
  first.unmount();

  const again = await open('0.2.0');

  expect(screen.queryByRole('alertdialog')).toBeNull();
  again.unmount();

  await open('0.3.0');
  expect(await announced('0.3.0')).toBeDefined();
});

it('waits until setup is done', async () => {
  const setup = await open('0.5.0', { setupComplete: false });

  expect(screen.queryByRole('alertdialog')).toBeNull();
  setup.unmount();

  await open('0.5.0');
  expect(await announced('0.5.0')).toBeDefined();
});

it('starts the update it offers, and leaves its notes a click away', async () => {
  const { started, router } = await open('0.4.0', { update: 'all' });
  const message = within(await announced('0.4.0'));

  const notes = await message.findByRole<HTMLAnchorElement>('link', { name: "What's new" });

  expect(notes.href).toBe(release('0.4.0').url);
  fireEvent.click(message.getByRole('button', { name: 'Update all' }));
  await waitFor(() => expect(started[0]).toBe('POST'));
  await waitFor(() => expect(router.state.location.href).toBe('/settings/instances#linked'));

  const done = await screen.findByRole(
    'alertdialog',
    { name: 'Update successful' },
    { timeout: 3000 },
  );

  expect(done.textContent).toContain('Every instance is on it.');
});

it('says how an update ended in the window that opens after it', async () => {
  const before = await open('0.6.0', { update: 'one', ends: false });

  fireEvent.click(await within(await announced('0.6.0')).findByRole('button', { name: 'Update' }));
  await waitFor(() => expect(before.started).toContain('GET'));
  before.unmount();
  act(() => toastQueue.clear());

  await open('0.6.0');
  expect(await screen.findByRole('alertdialog', { name: 'Update successful' })).toBeDefined();
});

it('forgets an update that was started long ago', async () => {
  awaitedOutcome.setState({ since: Date.now() - 24 * 60 * 60_000 });

  const { started } = await open('0.6.0');

  await waitFor(() => expect(started).toContain('GET'));
  await waitFor(() => expect(awaitedOutcome.getState().since).toBe(0));
  expect(screen.queryByRole('alertdialog', { name: 'Update successful' })).toBeNull();
});
