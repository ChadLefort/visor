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

test('the visor button says it adds the skill, and shows what happened to it', async () => {
  const linked: unknown[] = [];

  const { user } = await renderWebComponent(<Page />, {
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/setup/tools') {
        return Response.json([{ tool: 'visor', installed: true, bundled: true, linkable: true }]);
      }

      if (pathname === '/api/setup/tools/link') {
        linked.push(await request.json());

        return Response.json({ path: '/fixture/visor', skill: 'The visor-cli skill is there.' });
      }

      return Response.json({ error: 'Not found' }, { status: 404 });
    },
  });

  await user.click(
    await screen.findByRole('button', { name: 'Use in Terminal and add its skill' }),
  );

  expect(await screen.findByText('The visor-cli skill is there.')).toBeTruthy();
  expect(linked).toEqual([{ tool: 'visor' }]);
});
