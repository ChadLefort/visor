import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import type { View } from '@visor/cli-shared/app/view';
import { sharedViews } from '@visor/cli-shared/app/views';
import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { githubFixture, pullFixture } from '@visor/cli-shared/features/github/client.fixture';
import { routeDirectory } from '@visor/cli-shared/managed/proxy/traefik.fixture';

import { ADDRESSES } from './useAddressRow';
import { git, worktreesFixture } from './worktrees.fixture';

const definition = { sections: [], views: sharedViews, worktree: { label: 'Worktree' } };

const originalEnv = { ...process.env };

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();

  restoreEnv(originalEnv);
});

type Options = NonNullable<Parameters<typeof worktreesFixture>[0]> & { view?: View };

const openWorktrees = async ({ view = { name: 'worktrees' }, ...given }: Options = {}) => {
  const fixture = await worktreesFixture(given);

  cleanups.push(fixture.remove);

  const { github } = githubFixture({
    mine: [pullFixture(412, 'Keep the login path')],
    branchPulls: { side: { number: 412, state: 'merged', mergeable: 'unknown' } },
  });

  const exits: ((() => Promise<number>) | undefined)[] = [];

  const page = await openShell({
    definition,
    github,
    width: 110,
    managed: fixture.managed,
    worktree: { repo: fixture.repo, root: fixture.root },
    initialView: view,
    onExit: async (options) => {
      exits.push(options?.run);
    },
  });

  cleanups.push(page.leave);
  await page.sees('Stopped  3');

  return { ...fixture, page, exits };
};

test('each worktree says what runs in it, and opens to its services and pull request', async () => {
  const { page } = await openWorktrees();

  await page.sees('Running  2');
  await page.sees('Stopped  3');
  await page.sees('Merged');
  await page.click('hosted');
  await page.sees('This computer · Everything committed');
  await page.click('Port 3001');
  await page.sees('listening on 3001');
  await page.click('side');
  await page.click('In a terminal');
  await page.sees(`process ${process.pid}. Stop it there.`);
  await page.click('Pull request');
  await page.sees('What 412 does.');
});

test('a worktree stops, then starts again with what it ran', async () => {
  const { page, root, requests } = await openWorktrees();
  const hosted = join(root, 'hosted');

  await page.click('hosted');
  await page.sees('Port 3001');
  await page.press('s');
  await page.sees('Stopped hosted');
  await page.sees('Start services');
  await page.press('s');
  await page.sees('Started hosted');
  await page.sees('Sign in as chell.');

  expect(requests('stop')).toEqual([{ workspace: hosted, services: undefined }]);
  expect(requests('start')).toEqual([{ workspace: hosted, services: ['api'] }]);
});

test('one service starts beside what runs, and stops alone', async () => {
  const { page, root, requests } = await openWorktrees();
  const hosted = join(root, 'hosted');

  await page.click('hosted');
  await page.sees('Port 3001');
  await page.press('j');
  await page.sees('Stop api');
  await page.press('j');
  await page.sees('Start app');
  await page.press('s');
  await page.sees('Stop app');
  await page.press('s');
  await page.sees('Stopped app');

  expect(requests('start')).toEqual([{ workspace: hosted, services: ['api', 'app'] }]);
  expect(requests('stop')).toEqual([{ workspace: hosted, services: ['app'] }]);
});

test('a worktree not set up yet asks where it should run, and can start in a container', async () => {
  const { page, root, repo, requests } = await openWorktrees();

  await page.click('fresh');
  await page.press('s');
  await page.sees('Where should fresh run?');
  await page.sees('no dev container config');
  await page.click('Dev container');
  await page.sees('What should run?');
  await page.click('Everything');
  await page.sees('Started fresh');

  expect(requests('prepare')).toMatchObject([
    { sourceRepo: repo, root, name: 'fresh', branch: 'fresh', mode: 'container' },
  ]);
  expect(requests('start')).toEqual([
    { workspace: join(root, 'fresh'), services: ['api', 'app'], mode: 'container' },
  ]);
});

test('a container start without Docker says so and prepares nothing', async () => {
  const { page, requests } = await openWorktrees({ docker: false });

  await page.click('fresh');
  await page.press('s');
  await page.click('Dev container');
  await page.click('Everything');
  await page.sees("Docker isn't running. Start Docker Desktop, then try again.");

  expect(requests('prepare')).toEqual([]);
});

test('a failed start keeps its output under the worktree, without secrets', async () => {
  const { page } = await openWorktrees({
    failStart: [
      'Container command failed.',
      'Last output:',
      'npm ERR! _authToken=ghp_abcdefghijklmnopqrstuvwxyz0123',
      'Full output: /repo/managed-container.log',
    ].join('\n'),
  });

  await page.click('box');
  await page.press('s');
  await page.click('Everything');
  await page.sees("Didn't work");
  await page.sees('npm ERR! _authToken=[redacted]');
  await page.sees('Full output: /repo/managed-container.log');
});

test('removing a worktree warns about files not committed, stops it first and can cancel', async () => {
  const { page, root, repo, requests } = await openWorktrees();
  const hosted = join(root, 'hosted');

  await writeFile(join(hosted, 'notes.md'), 'not committed\n');
  await page.click('hosted');
  await page.press('x');
  await page.sees("1 file in it isn't committed, and would be lost.");
  await page.sees('Stops 1 service first.');
  await page.enter();
  await page.gone('Remove hosted?');
  expect(existsSync(hosted)).toBeTrue();

  await page.press('x');
  await page.sees('Remove it and its branch');
  await page.press('b');
  await page.sees('Removed hosted and its branch');
  await page.gone('hosted  ');

  expect(requests('remove')).toEqual([{ workspace: hosted }]);
  expect(existsSync(hosted)).toBeFalse();
  expect((await git(repo, 'branch', '--list', 'hosted')).stdout).toBe('');
});

test('a branch Git would lose stays when its worktree goes', async () => {
  const { page, root, repo } = await openWorktrees();
  const side = join(root, 'side');

  await git(side, 'commit', '--quiet', '--allow-empty', '-m', 'only here');
  await page.click('side');
  await page.press('x');
  await page.sees('Remove it and its branch');
  await page.press('b');
  await page.sees('Git kept its branch');

  expect(existsSync(side)).toBeFalse();
  expect((await git(repo, 'branch', '--list', 'side')).stdout).toContain('side');
});

test('the main checkout is never offered for removal', async () => {
  const { page } = await openWorktrees();

  await page.click('shop');
  await page.sees('Start services');
  await page.gone('Remove');
});

test('a container goes alone and leaves its worktree', async () => {
  const { page, root, requests } = await openWorktrees();

  await page.click('box');
  await page.press('x');
  await page.sees('data volumes go too');
  await page.press('d');
  await page.sees('Removed the dev container of box');

  expect(requests('remove')).toEqual([{ workspace: join(root, 'box') }]);
  expect(existsSync(join(root, 'box'))).toBeTrue();
});

test('a new worktree takes a name, then opens on the page', async () => {
  const { page, root, exits } = await openWorktrees();

  await page.sees('Running  2');
  await page.press('n');
  await page.sees('New worktree  On a new branch');
  await page.sees('spare');
  await page.type('login path');
  await page.sees('New branch login-path');
  await page.enter();
  await page.sees('Where should login-path run?');
  await page.sees('Runs beside your own files');
  await page.enter();
  await page.sees('Created login-path');
  await page.sees('Stopped  4');

  expect((await git(join(root, 'login-path'), 'branch', '--show-current')).stdout).toBe(
    'login-path',
  );
  expect(exits).toEqual([]);
});

test('one asked for by the command opens a shell in it', async () => {
  const { page, root, exits } = await openWorktrees({ view: { name: 'worktrees', create: {} } });

  await page.sees('spare');
  await page.click('spare');
  await page.sees('Where should spare run?');
  await page.sees('Runs beside your own files');
  await page.enter();
  await page.until(() => exits.length > 0);

  expect(existsSync(join(root, 'spare', 'README.md'))).toBeTrue();
});

test('turning off local addresses asks first, since every worktree loses its names', async () => {
  const { page, dockerCalls } = await openWorktrees({ view: { name: 'worktrees', at: ADDRESSES } });
  const STOP = ['stop', 'visor-managed-proxy'];

  await page.sees('On, 2 names');
  await page.press('s');
  await page.sees('Every worktree loses its .localhost names');
  await page.press('n');
  await page.gone('Every worktree loses');
  expect(dockerCalls).not.toContainEqual(STOP);

  await page.press('s');
  await page.sees('Turn off local addresses?');
  await page.press('y');
  await page.sees('Local addresses are off');
  await page.sees('Local addresses  Off');
  expect(dockerCalls).toContainEqual(STOP);
});

test('names a removed worktree left behind go after asking', async () => {
  const { page } = await openWorktrees({ view: { name: 'worktrees', at: ADDRESSES } });
  const left = `${'f'.repeat(20)}.api.yaml`;

  expect(await readdir(routeDirectory())).toContain(left);

  await page.click('Orphaned routes from deleted');
  await page.press('x');
  await page.sees('so nothing uses these names');
  await page.press('y');
  await page.sees('Removed the old names');
  await page.gone('Orphaned routes');

  expect(await readdir(routeDirectory())).not.toContain(left);
});
