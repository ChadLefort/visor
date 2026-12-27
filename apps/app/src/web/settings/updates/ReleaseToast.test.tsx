/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';
import { toastQueue } from '@visor/ui/toasts/toast';
import { Toasts } from '@visor/ui/toasts/Toasts';

import { DASHBOARD_KEY } from '~/web/data/query-keys';

import { settingsDashboard } from '../Settings.fixture';
import { ReleaseToast } from './ReleaseToast';

afterEach(() => act(() => toastQueue.clear()));

const release = (version: string) => ({
  title: `Version ${version} is out`,
  url: `https://github.com/ChadLefort/visor/releases/tag/v${version}`,
});

const open = async (version: string) => {
  const queryClient = testQueryClient();

  const page = renderComponent(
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
          return Response.json({ ...settingsDashboard, newRelease: release(version) });
        }
      },
    },
  );

  await waitFor(() => expect(queryClient.getQueryData(DASHBOARD_KEY)).toBeDefined());

  return page;
};

const announced = (version: string) =>
  screen.findByRole('alertdialog', { name: release(version).title });

it('names a new version once, and the next one again', async () => {
  const first = await open('0.2.0');

  fireEvent.click(within(await announced('0.2.0')).getByRole('button', { name: 'Close' }));
  first.unmount();

  const again = await open('0.2.0');

  expect(screen.queryByRole('alertdialog')).toBeNull();
  again.unmount();

  await open('0.3.0');
  expect(await announced('0.3.0')).toBeDefined();
});
