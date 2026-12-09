import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { requireTestHome } from '@visor/testing/isolation/isolation';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createTerminalChatService } from '~/server/terminal-chat/service';

import { createTerminalRoutes } from './route';
import type { Terminals } from './sessions';

const composerOf = async (cwd: string, program = 'zsh') => {
  const terminals = {
    foreground: async () => ({ cwd, program }),
    folder: () => undefined,
  } as unknown as Terminals;

  const routes = mountRoutes(
    '/api',
    createTerminalRoutes(
      {} as Parameters<typeof createTerminalRoutes>[0],
      terminals,
      () => ({ streams: new Set(), authorized: async () => true }),
      createTerminalChatService(),
      async (directory) => directory === '/work/visor',
    ),
  );

  return (await (await routes.request('/api/terminals/home/composer')).json()) as {
    folder: string | null;
    skills: { typed: string }[];
  };
};

test("a terminal's directory is offered for file mentions only when Visor already knows it", async () => {
  expect(await composerOf('/work/visor')).toEqual({ folder: '/work/visor', skills: [] });
  expect(await composerOf('/Users/owner/private')).toEqual({ folder: null, skills: [] });
});

test("an agent's skills come from the test home the server runs with", async () => {
  const home = requireTestHome();
  const repo = mkdtempSync(join(tmpdir(), 'composer-route-'));

  mkdirSync(join(home, '.claude', 'commands'), { recursive: true });
  mkdirSync(join(repo, '.git'), { recursive: true });
  writeFileSync(join(home, '.claude', 'commands', 'standup.md'), 'Write the standup\n');

  expect((await composerOf(repo, 'claude')).skills.map(({ typed }) => typed)).toEqual(['/standup']);
});
