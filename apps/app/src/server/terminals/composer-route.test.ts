import { expect, test } from 'bun:test';

import { mountRoutes } from '~/lib/http/routes.fixture';

import { createTerminalRoutes } from './route';
import type { Terminals } from './sessions';

const folderOf = async (cwd: string) => {
  const terminals = {
    foreground: async () => ({ cwd, program: 'zsh' }),
    folder: () => undefined,
  } as unknown as Terminals;

  const routes = mountRoutes(
    '/api',
    createTerminalRoutes(
      {} as Parameters<typeof createTerminalRoutes>[0],
      terminals,
      () => ({ streams: new Set(), authorized: async () => true }),
      undefined,
      async (folder) => folder === '/work/visor',
    ),
  );

  return (await (await routes.request('/api/terminals/home/composer')).json()) as {
    folder: string | null;
    skills: unknown[];
  };
};

test("a terminal's folder is offered for file mentions only when Visor already knows it", async () => {
  expect(await folderOf('/work/visor')).toEqual({ folder: '/work/visor', skills: [] });
  expect(await folderOf('/Users/owner/private')).toEqual({ folder: null, skills: [] });
});
