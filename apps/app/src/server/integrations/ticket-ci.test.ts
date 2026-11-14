import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId } from '@earendil-works/pi-durable';
import type { ExecutionEnv } from '@earendil-works/pi-durable/env';

import { createTicketCiReaders } from './ticket-ci';

const cleanup: string[] = [];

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
    harness: { snapshot: (async () => ({ item })) as never },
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

// Which folder a chat's checks are read in: everything after choosing it is stubbed to stop there.
const checkoutFor = async (item: Record<string, unknown>) => {
  const folders: string[] = [];

  const readers = createTicketCiReaders({
    harness: { snapshot: (async () => ({ item })) as never },
    resolveOwner: async () => 1 as ConversationId,
    readJobLog: async () => '',
    createEnv: (cwd) => {
      folders.push(cwd);

      return {} as ExecutionEnv;
    },
    run: () => {
      throw new Error('stop here');
    },
  });

  await readers.ci.view(String(item.key), BACKGROUND_CONTEXT).catch(() => {});
  await readers.close();

  return folders[0];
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
  // Without a linked ticket, or one with no worktree, the chat's own folder.
  expect(await checkoutFor(chat)).toBe(repo);
  expect(await checkoutFor({ ...chat, linkedTicket: { key: 'PROJ-8' } })).toBe(repo);
});

// The first command a CI read for `pull` would run, stopped there.
const firstCommand = async (item: Record<string, unknown>, pull?: string) => {
  const commands: string[][] = [];

  const readers = createTicketCiReaders({
    harness: { snapshot: (async () => ({ item })) as never },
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

  // The current one reads the worktree's own branch first.
  expect((await firstCommand(item)).command?.[0]).toBe('git');

  expect((await firstCommand(item, functions)).command).toEqual([
    'gh',
    'pr',
    'view',
    '3',
    '--repo',
    'github.com/example/functions',
    '--json',
    'headRefOid,headRefName',
  ]);

  const stranger = await firstCommand(item, 'https://github.com/example/other/pull/9');

  expect(stranger.command).toBeUndefined();
  expect(String(stranger.read)).toContain('No owned live PR binding');
});
