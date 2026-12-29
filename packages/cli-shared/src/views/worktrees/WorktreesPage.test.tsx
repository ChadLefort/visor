import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { ADDRESSES } from '@visor/cli-shared/app/view';
import type { View } from '@visor/cli-shared/app/view';
import { sharedViews } from '@visor/cli-shared/app/views';
import { fixtureBackend } from '@visor/cli-shared/chat/backend/backend.fixture';
import type { ChatBackend } from '@visor/cli-shared/chat/backend/client';
import { dashboardFixture } from '@visor/cli-shared/chat/backend/conversation.fixture';
import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { githubFixture, pullFixture } from '@visor/cli-shared/features/github/client.fixture';
import { routeDirectory } from '@visor/cli-shared/managed/proxy/traefik.fixture';

import { git, worktreesFixture } from './worktrees.fixture';

const definition: AppDefinition = { sections: [], views: sharedViews };

const originalEnv = { ...process.env };

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();

  mock.restore();
  restoreEnv(originalEnv);
});

type Options = NonNullable<Parameters<typeof worktreesFixture>[0]> & {
  view?: View;
  chats?: ChatBackend;
  merged?: string;
  devvm?: boolean;
  worktree?: AppDefinition['worktree'];
};

const openWorktrees = async (options: Options = {}) => {
  const { view = { name: 'worktrees' }, chats, merged = 'side', devvm = false, ...rest } = options;
  const { worktree, ...given } = rest;
  const which = Bun.which.bind(Bun);

  spyOn(Bun, 'which').mockImplementation((command, options) =>
    command === 'devvm' ? (devvm ? fixture.devvm : null) : which(command, options),
  );

  const fixture = await worktreesFixture(given);

  cleanups.push(fixture.remove);

  const { github } = githubFixture({
    mine: [pullFixture(412, 'Keep the login path')],
    branchPulls: { [merged]: { number: 412, state: 'merged', mergeable: 'unknown' } },
  });

  const exits: ((() => Promise<number>) | undefined)[] = [];

  const page = await openShell({
    definition: { ...definition, worktree },
    github,
    width: 110,
    managed: fixture.managed,
    worktree: { repo: fixture.repo, root: fixture.root },
    initialView: view,
    ...(chats && { chats }),
    onExit: async (options) => {
      exits.push(options?.run);
    },
  });

  cleanups.push(page.leave);
  await page.sees('Merged');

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

test('l opens a worktree and closes it again, but only from its own row', async () => {
  const { page } = await openWorktrees();

  await page.click('side');
  await page.sees('Pull request');
  await page.press('l');
  await page.gone('Pull request');
  await page.press('l');
  await page.sees('Pull request');

  for (const _ of ['api', 'app', 'pull request']) await page.press('j');

  await page.press('l');
  await page.sees('h Close');
  await page.sees('Pull request');
  await page.press('h');
  await page.gone('Pull request');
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

test('a project without services of its own offers no start', async () => {
  const { page } = await openWorktrees({ offered: [] });

  await page.click('side');
  await page.sees('Shell here');
  await page.gone('Start services');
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

test('a worktree not set up yet asks only what should run', async () => {
  const { page, root, requests } = await openWorktrees();

  await page.click('fresh');
  await page.press('s');
  await page.sees('What should run?');
  await page.click('Everything');
  await page.sees('Started fresh');

  expect(requests('start')).toEqual([{ workspace: join(root, 'fresh'), services: ['api', 'app'] }]);
});

test('a failed start keeps its output under the worktree, without secrets', async () => {
  const { page } = await openWorktrees({
    failStart: ['npm ci failed:', 'npm ERR! _authToken=ghp_abcdefghijklmnopqrstuvwxyz0123'].join(
      '\n',
    ),
  });

  await page.click('box');
  await page.press('s');
  await page.sees('What should run?');
  await page.enter();
  await page.sees("Didn't work");
  await page.sees('npm ERR! _authToken=[redacted]');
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

test('a new worktree takes a name, then opens on the page', async () => {
  const { page, root, exits } = await openWorktrees();

  await page.sees('Running  2');
  await page.press('n');
  await page.sees('New worktree  On a new branch');
  await page.sees('spare');
  await page.type('login path');
  await page.sees('New branch login-path');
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

test('the keys stay with a worktree when stopping it moves its row', async () => {
  const { page, root, requests } = await openWorktrees();
  const hosted = join(root, 'hosted');

  await page.press('s');
  await page.sees('Stopped hosted');
  await page.sees('Start services');
  await page.press('s');
  await page.sees('Started hosted');

  expect(requests('stop')).toEqual([{ workspace: hosted, services: undefined }]);
});

test('keys typed in one go act on the row the first one moved to', async () => {
  const { page, requests } = await openWorktrees();

  await page.type('js');
  await page.sees('Started side');
  expect(requests('stop')).toEqual([]);
});

test('files left after the question was asked keep the worktree and its services', async () => {
  const { page, root, requests } = await openWorktrees();
  const box = join(root, 'box');

  await page.click('box');
  await page.press('x');
  await page.sees('Everything in it is committed.');
  await writeFile(join(box, 'notes.md'), 'not committed\n');
  await page.press('y');
  await page.sees("box has files that aren't committed. Nothing was removed.");

  expect(requests('remove')).toEqual([]);
  expect(existsSync(box)).toBeTrue();
});

test('one service of a worktree not set up yet starts alone', async () => {
  const { page, root, requests } = await openWorktrees();

  await page.click('fresh');
  await page.press('j');
  await page.press('s');
  await page.sees('Started api');

  expect(requests('start')).toEqual([{ workspace: join(root, 'fresh'), services: ['api'] }]);
});

test('worktrees whose pull request merged are listed apart', async () => {
  const { page } = await openWorktrees({ merged: 'fresh' });

  await page.sees('Merged  1');
  expect(await page.rowOf('fresh')).toBeGreaterThan(await page.rowOf('Merged  1'));
});

test('leaving a chat started in a worktree comes back to it', async () => {
  const backend = fixtureBackend();

  cleanups.push(backend.close);
  backend.show('/api/events', dashboardFixture());

  const { page, exits } = await openWorktrees({ chats: backend.chats });

  await page.press('c');
  await page.sees('What should change in hosted?');
  await page.press('ESCAPE');
  await page.press(' ');
  await page.click('Leave');
  await page.sees('Running  2');
  expect(exits).toEqual([]);
});

test('the new worktree pop-up a command asked for opens once', async () => {
  const { page } = await openWorktrees({ view: { name: 'worktrees', create: {} } });

  await page.sees('spare');
  await page.press('ESCAPE');
  await page.press('ESCAPE');
  await page.gone('spare');
  await page.click('side');
  await page.click('Pull request');
  await page.sees('What 412 does.');
  await page.press('q');
  await page.sees('Running  2');
  expect(await page.frame()).not.toContain('spare');
});

const nameNew = async ({ page }: Awaited<ReturnType<typeof openWorktrees>>, name: string) => {
  await page.press('n');
  await page.sees('spare');
  await page.type(name);
  await page.sees(`New branch ${name}`);
  await page.enter();
};

test('with devvm, a new worktree asks where it runs, and Enter keeps it on this computer', async () => {
  const opened = await openWorktrees({ devvm: true });
  const { page, requests } = opened;

  await nameNew(opened, 'login');
  await page.sees('Where should login run?');
  await page.sees('Its own VM');
  await page.enter();
  await page.sees('Created login');
  await page.sees('Stopped  4');

  expect(requests('prepare')).toEqual([]);
});

test('its own VM is made after the worktree, says how far it is, then marks the row', async () => {
  const packages = Promise.withResolvers<undefined>();
  const ready = Promise.withResolvers<undefined>();

  const opened = await openWorktrees({
    devvm: true,
    prepareVm: async (onStep) => {
      await packages.promise;
      onStep('packages');
      await ready.promise;
    },
  });

  const { page, repo, root, requests } = opened;

  await nameNew(opened, 'login');
  await page.click('Its own VM');
  await page.sees('Preparing its VM...');
  await page.sees('a few minutes longer the first time');
  packages.resolve(undefined);
  await page.sees('Installing the project’s packages in the VM.');
  ready.resolve(undefined);
  await page.sees('login is ready in its VM');
  await page.gone('Installing the project’s packages');

  expect((await page.frame()).split('\n').find((line) => line.includes('login  '))).toContain('VM');
  expect(existsSync(join(root, 'login', 'README.md'))).toBeTrue();
  expect(requests('prepare')).toEqual([
    { mode: 'vm', sourceRepo: repo, root, name: 'login', branch: 'login', setupFiles: [] },
  ]);
});

test('a VM that fails keeps the worktree with the reason, and R tries again', async () => {
  let tries = 0;

  const opened = await openWorktrees({
    devvm: true,
    prepareVm: async () => {
      tries += 1;

      if (tries === 1) throw new Error('devvm failed: no disk space left');
    },
  });

  const { page, root } = opened;

  await nameNew(opened, 'login');
  await page.click('Its own VM');
  await page.sees("Didn't work");
  await page.sees('no disk space left');
  await page.sees('VM not ready');
  expect(existsSync(join(root, 'login', 'README.md'))).toBeTrue();

  await page.click('login  ');
  await page.sees('Try again');
  expect(await page.frame()).not.toContain('Shell here');
  await page.press('R');
  await page.sees('login is ready in its VM');
  await page.gone("Didn't work");
  expect(tries).toBe(2);
});

test('a profile picked for a VM starts its services there', async () => {
  const opened = await openWorktrees({
    devvm: true,
    worktree: { profiles: () => ({ shopfront: { description: 'The shop', services: ['app'] } }) },
  });

  const { page, root, requests, exits } = opened;

  await nameNew(opened, 'login');
  await page.click('Its own VM');
  await page.sees('What should login start?');
  await page.click('shopfront');
  await page.sees('Started login');

  expect(requests('start')).toEqual([{ workspace: join(root, 'login'), services: ['app'] }]);
  expect(exits).toEqual([]);
});

test('one asked for by the command opens its shell inside the VM', async () => {
  const { page, root, requests, exits } = await openWorktrees({
    devvm: true,
    view: { name: 'worktrees', create: {} },
  });

  await page.click('spare');
  await page.click('Its own VM');
  await page.until(() => exits.length > 0);

  expect(requests('shell')).toEqual([join(root, 'spare')]);
});

test('a shell opens in the VM of a worktree that has one, and here for the rest', async () => {
  const { page, root, requests, exits } = await openWorktrees({ vms: { box: 'own' } });

  await page.click('side');
  await page.press('t');
  await page.until(() => exits.length === 1);
  expect(requests('shell')).toEqual([]);

  await page.click('box');
  await page.press('t');
  await page.until(() => exits.length === 2);
  expect(requests('shell')).toEqual([join(root, 'box')]);
});

test('removing a worktree says its own VM goes too, but not one it shares', async () => {
  const { page, root, requests } = await openWorktrees({ vms: { box: 'own', fresh: 'shared' } });

  await page.click('fresh');
  await page.press('x');
  await page.sees('Everything in it is committed.');
  expect(await page.frame()).not.toContain('Deletes its VM too.');
  await page.press('n');
  await page.gone('Remove fresh?');

  await page.click('box');
  await page.press('x');
  await page.sees('Deletes its VM too.');
  await page.sees('Remove it, keep its branch');
  await page.press('y');
  await page.sees('Removed box');
  expect(requests('remove')).toEqual([{ workspace: join(root, 'box') }]);
});

test('a worktree whose VM works on its own copy says so, and that its commits come back first', async () => {
  const { page } = await openWorktrees({ devvm: true, vms: { box: 'copy' } });

  await page.click('box');
  await page.sees('Works on its own copy');
  await page.press('x');
  await page.sees('commits back first');
  await page.sees('Deletes its VM too.');
  expect(await page.frame()).not.toContain('Everything in it is committed.');
});

test('a VM left unfinished says so after a restart, and R finishes it', async () => {
  const { page, repo, root, requests } = await openWorktrees({ vms: { box: 'unfinished' } });

  await page.click('box');
  await page.sees('VM not ready');
  await page.gone('Start services');
  await page.gone('Shell here');
  await page.press('j');
  await page.press('s');
  expect(requests('start')).toEqual([]);

  await page.press('k');
  await page.press('R');
  await page.sees('box is ready in its VM');
  await page.gone('VM not ready');
  await page.sees('Shell here');

  expect(requests('prepare')).toEqual([
    { mode: 'vm', sourceRepo: repo, root, name: 'box', branch: 'box', setupFiles: [] },
  ]);
});

test.if(process.platform === 'darwin')(
  'a worktree a shared VM has locked stays whole, services and all',
  async () => {
    const { page, root, requests } = await openWorktrees({ vms: { box: 'shared' } });

    await page.click('box');
    await page.press('x');
    await page.sees('Remove it, keep its branch');
    await page.press('y');
    await page.sees('Git files are locked');

    expect(requests('remove')).toEqual([]);
    expect(existsSync(join(root, 'box'))).toBeTrue();
  },
);

const PROFILES: AppDefinition['worktree'] = {
  profiles: () => ({
    shopfront: { description: 'The shop', services: ['app'] },
    remote: { description: 'Against staging' },
  }),
  autoStartProfile: 'remote',
};

test('a VM offers only the profiles that name services', async () => {
  const opened = await openWorktrees({ devvm: true, worktree: PROFILES });
  const { page } = opened;

  await nameNew(opened, 'login');
  await page.click('Its own VM');
  await page.sees('shopfront');
  expect(await page.frame()).not.toContain('Against staging');
});

test('a VM skips the profile question when no profile names services', async () => {
  const opened = await openWorktrees({
    devvm: true,
    worktree: { profiles: () => ({ remote: { description: 'Against staging' } }) },
  });

  await nameNew(opened, 'login');
  await opened.page.click('Its own VM');
  await opened.page.sees('login is ready in its VM');
});

test('a profile the command asked for without services just opens the shell in a VM', async () => {
  const { page, root, requests, exits } = await openWorktrees({
    devvm: true,
    worktree: PROFILES,
    view: { name: 'worktrees', create: { autoStartProfile: 'remote' } },
  });

  await page.click('spare');
  await page.click('Its own VM');
  await page.until(() => exits.length > 0);

  expect(requests('start')).toEqual([]);
  expect(requests('shell')).toEqual([join(root, 'spare')]);
});
