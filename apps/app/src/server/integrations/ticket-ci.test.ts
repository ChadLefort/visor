import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId } from '@earendil-works/pi-durable';
import type { ExecutionEnv } from '@earendil-works/pi-durable/env';

import { createTicketCiReaders } from './ticket-ci';

const cleanup: string[] = [];

const noVms = () => ({
  tickets: { grantOf: async () => undefined },
  chatInVm: async () => undefined,
});

afterEach(async () => {
  for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const run = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', ...args],
    { cwd },
  );

  if (run.exitCode !== 0) throw new Error(run.stderr.toString());

  return run.stdout.toString().trim();
};

test.each([
  { pushed: false, redirected: false },
  { pushed: true, redirected: false },
  { pushed: false, redirected: true },
  { pushed: true, redirected: true },
])('CI reads its checkout head with %j', async ({ pushed, redirected }) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-ticket-ci-head-')));
  const repo = join(root, 'repo');
  const other = join(root, 'other');
  const branch = 'PROJ-7-cleanup';

  cleanup.push(root);
  git(root, 'init', '-q', '-b', branch, repo);
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'base');
  git(repo, 'remote', 'add', 'origin', 'https://github.com/example/site.git');

  const head = git(repo, 'rev-parse', 'HEAD');

  if (pushed) {
    git(repo, 'update-ref', `refs/remotes/origin/${branch}`, head);
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'unpushed repair');
  }

  git(root, 'init', '-q', '-b', branch, other);
  git(other, 'commit', '-q', '--allow-empty', '-m', 'another checkout');
  expect(git(other, 'rev-parse', 'HEAD')).not.toBe(head);

  const item = {
    key: 'PROJ-7',
    kind: 'coding',
    stage: 'babysit',
    workspace: repo,
    ...(pushed ? { branch } : {}),
    pullRequest: { number: 4, url: 'https://github.com/example/site/pull/4' },
  };

  const readers = createTicketCiReaders({
    vmVisors: noVms,
    harness: { snapshot: async () => ({ item }) },
    resolveOwner: async () => 1 as ConversationId,
    readJobLog: async () => '',
    run: async (env, argv, options, context) => {
      if (argv[0] === 'git') return env.exec(argv, options, context);

      if (argv[0] !== 'gh') throw new Error('Unexpected fixture command.');

      let value: unknown;

      if (argv[1] === 'pr' && argv[2] === 'view') {
        value = {
          number: 4,
          url: item.pullRequest.url,
          headRefOid: head,
          headRefName: branch,
          baseRefName: 'main',
          baseRefOid: head,
          state: 'OPEN',
          isCrossRepository: false,
        };
      } else if (
        (argv[1] === 'pr' && argv[2] === 'checks') ||
        (argv[1] === 'run' && argv[2] === 'list')
      ) {
        value = [];
      } else throw new Error('Unexpected fixture GitHub command.');

      options.onOutput?.(JSON.stringify(value), context, { stream: 'stdout' });

      return { ok: true, value: { exitCode: 0 } };
    },
  });

  const previous = process.env.GIT_DIR;

  if (redirected) process.env.GIT_DIR = join(other, '.git');

  try {
    expect(await readers.ci.view(item.key, BACKGROUND_CONTEXT)).toMatchObject({
      state: 'empty',
      identity: { head, branch },
    });
  } finally {
    if (previous === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = previous;

    await readers.close();
  }
});

const checkoutFor = async (item: Record<string, unknown>) => {
  const directories: string[] = [];

  const readers = createTicketCiReaders({
    vmVisors: noVms,
    harness: { snapshot: async () => ({ item }) },
    resolveOwner: async () => 1 as ConversationId,
    readJobLog: async () => '',
    createEnv: (cwd) => {
      directories.push(cwd);

      return {} as ExecutionEnv;
    },
    run: () => {
      throw new Error('stop here');
    },
  });

  await readers.ci.view(String(item.key), BACKGROUND_CONTEXT).catch(() => {});
  await readers.close();

  return directories[0];
};

test("a chat's checks come from the worktree its agent made for the linked ticket", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-ticket-ci-')));
  const repo = join(root, 'repo');
  const worktree = join(root, 'repo.worktrees', 'PROJ-7-cleanup');

  cleanup.push(root);
  git(root, 'init', '-q', '-b', 'main', repo);
  await writeFile(join(repo, 'base.txt'), 'base\n');
  git(repo, 'add', 'base.txt');
  git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'worktree', 'add', '-q', '-b', 'PROJ-7-cleanup', worktree);

  const chat = {
    key: 'chat-1',
    kind: 'chat',
    stage: 'research',
    sourceRepo: repo,
    pullRequest: { number: 4, url: 'https://github.com/example/site/pull/4' },
  };

  expect(await checkoutFor({ ...chat, linkedTicket: { key: 'PROJ-7' } })).toBe(
    await realpath(worktree),
  );
  expect(await checkoutFor(chat)).toBe(repo);
  expect(await checkoutFor({ ...chat, linkedTicket: { key: 'PROJ-8' } })).toBe(repo);
});

const firstCommand = async (item: Record<string, unknown>, pull?: string) => {
  const commands: string[][] = [];

  const readers = createTicketCiReaders({
    vmVisors: noVms,
    harness: { snapshot: async () => ({ item }) },
    resolveOwner: async () => 1 as ConversationId,
    readJobLog: async () => '',
    createEnv: () => ({}) as ExecutionEnv,
    run: (_env, argv) => {
      commands.push([...argv]);

      throw new Error('stop here');
    },
  });

  const read = await readers.ci
    .view(String(item.key), BACKGROUND_CONTEXT, pull)
    .catch((error: unknown) => error);

  await readers.close();

  return { command: commands[0], read };
};

test('another linked pull request’s checks read its head from GitHub, and one not linked gets none', async () => {
  const functions = 'https://github.com/example/functions/pull/3';

  const item = {
    key: 'PROJ-5',
    kind: 'coding',
    stage: 'babysit',
    workspace: '/work/PROJ-5',
    results: [],
    pullRequest: { number: 1, url: 'https://github.com/example/site/pull/1' },
    linkedPulls: [{ number: 3, url: functions }],
  };

  expect((await firstCommand(item)).command?.[0]).toBe('git');

  expect((await firstCommand(item, functions)).command).toEqual([
    'gh',
    'pr',
    'view',
    '3',
    '--json',
    'number,url,headRefOid,headRefName,baseRefName,baseRefOid,state,isCrossRepository',
    '--repo',
    'github.com/example/functions',
  ]);

  const stranger = await firstCommand(item, 'https://github.com/example/other/pull/9');

  expect(stranger.command).toBeUndefined();
  expect(String(stranger.read)).toContain('No owned live PR binding');
});

test('a ticket in a VM shows the checks and links of the pull requests Visor opened for it', async () => {
  const first = 'https://github.com/example/site/pull/4';
  const second = 'https://github.com/example/site/pull/5';
  const claimed = 'https://github.com/example/other/pull/9';
  const commands: string[][] = [];
  const shown = { url: claimed };

  const readers = createTicketCiReaders({
    vmVisors: () => ({
      tickets: {
        grantOf: async (key) =>
          key === 'PROJ-7'
            ? {
                vm: '/work/site',
                project: '/work/site',
                mode: 'auto',
                branches: [
                  { name: 'PROJ-7', tip: 'a'.repeat(40), pull: first },
                  { name: 'PROJ-7-next', tip: 'b'.repeat(40), pull: second },
                ],
              }
            : undefined,
      },
      chatInVm: async () => ({ pullRequest: { number: 4, url: shown.url } }),
    }),
    harness: { snapshot: async () => undefined },
    resolveOwner: () => Promise.reject(new Error('No ticket here.')),
    readJobLog: async () => '',
    readJiraSite: async () => 'https://jira.example.com',
    createEnv: () => ({}) as ExecutionEnv,
    run: (_env, argv) => {
      commands.push([...argv]);

      throw new Error('stop here');
    },
  });

  const viewed = async (pull?: string) => {
    commands.length = 0;
    await readers.ci.view('PROJ-7', BACKGROUND_CONTEXT, pull).catch(() => {});

    return commands[0]?.slice(0, 4);
  };

  expect(await viewed()).toEqual(['gh', 'pr', 'view', '5']);
  expect(await viewed(first)).toEqual(['gh', 'pr', 'view', '4']);
  expect(await viewed(claimed)).toBeUndefined();
  expect(await readers.links('PROJ-7', BACKGROUND_CONTEXT)).toMatchObject({
    github: { state: 'available', url: second },
    jira: { state: 'available', url: 'https://jira.example.com/browse/PROJ-7' },
  });

  shown.url = first;
  expect(await viewed()).toEqual(['gh', 'pr', 'view', '4']);
  await readers.close();
});
