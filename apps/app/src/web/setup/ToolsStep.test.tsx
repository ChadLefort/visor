/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';

import { useInstalledTools } from '~/web/data/installed-tools';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { ToolsStep } from './ToolsStep';

const Page = () => (
  <>
    <ToolsStep />
    <output>{useInstalledTools()?.gh ? 'GitHub is on' : 'GitHub is off'}</output>
  </>
);

test('Check again brings back the pages of a tool installed since', async () => {
  let gh = false;

  const { user } = await renderWebComponent(<Page />, {
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/setup/tools') return Response.json([]);

      if (pathname === '/api/tools') return Response.json({ gh, cli: [], vm: false });

      return Response.json({ error: 'Not found' }, { status: 404 });
    },
  });

  expect(await screen.findByText('GitHub is off')).toBeTruthy();

  gh = true;
  await user.click(await screen.findByRole('button', { name: 'Check again' }));

  expect(await screen.findByText('GitHub is on')).toBeTruthy();
});
