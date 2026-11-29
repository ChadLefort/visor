/** @vitest-environment happy-dom */
import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';

import { WithRouter } from '~/web/router/test-router.fixture';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

import { ErrorReportsGate } from './ErrorReportsGate';

afterEach(() => mock.restore());

const session = {
  authenticated: true,
  requiresAuth: true,
  owner: { id: '1', username: 'o', name: 'O' },
};

const server = () => {
  const asked: string[] = [];

  spyOn(globalThis, 'fetch').mockImplementation((async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { pathname } = new URL(url, 'http://localhost');

    asked.push(pathname);

    return Response.json(pathname === '/api/session' ? session : { state: 'off' });
  }) as typeof fetch);

  return asked;
};

const open = (errorReports: boolean | undefined) => {
  const client = new QueryClient();

  client.setQueryData(SETTINGS_KEY, {
    ...settingsFixture,
    settings: { ...settingsFixture.settings, errorReports },
  });

  return render(
    <QueryClientProvider client={client}>
      <WithRouter>
        <ErrorReportsGate />
      </WithRouter>
    </QueryClientProvider>,
  );
};

it('asks nothing of the server while reports are off', async () => {
  const asked = server();

  for (const off of [false, undefined]) {
    const page = open(off);

    await act(async () => {
      await Promise.resolve();
    });
    page.unmount();
  }

  expect(asked).toEqual([]);
});

it('asks the server what to do once the owner has turned reports on', async () => {
  const asked = server();

  open(true);

  await waitFor(() => expect(asked).toContain('/api/error-reports'));
});
