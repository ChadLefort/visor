/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { useRerunSetup } from './rerun-setup';

const Rerun = () => {
  const rerun = useRerunSetup();

  return (
    <button type="button" onClick={() => rerun.start(settingsFixture)}>
      Run setup again
    </button>
  );
};

test('running setup again keeps the settings, marks setup unfinished and goes home', async () => {
  const writes: unknown[] = [];

  const { user, router } = await renderWebComponent(<Rerun />, {
    route: '/settings/account',
    handleRequest: async (request) => {
      if (new URL(request.url).pathname !== '/api/settings') return undefined;

      const input = await request.json();

      writes.push(input);

      return Response.json({ ...settingsFixture, revision: input.revision + 1, ...input });
    },
  });

  await user.click(screen.getByRole('button', { name: 'Run setup again' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  expect(writes).toEqual([
    {
      revision: settingsFixture.revision,
      settings: { ...settingsFixture.settings, setupComplete: false, setupRerun: true },
    },
  ]);
});
