import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { GithubPull } from '@visor/shared/github/github';
import { withStage, withStanding } from '@visor/shared/github/github-stage';

import { createPullChat } from './pull-chat';

const pull: GithubPull = withStanding(
  withStage({
    repository: 'owner/app',
    number: 7,
    title: 'Add email',
    url: 'https://github.com/owner/app/pull/7',
    author: 'ada',
    draft: false,
    state: 'open' as const,
    branch: 'email',
    base: 'main',
    additions: 3,
    deletions: 1,
    review: 'none' as const,
    mergeable: 'mergeable' as const,
    checks: 'passed' as const,
    labels: [],
    updatedAt: '2026-11-01T00:00:00Z',
  }),
);

const source = (diff: string, body = 'Adds email to users.') => ({
  readPull: async () => ({ pull, body }),
  readPullDiff: async () => ({ patch: diff }),
});

const spots = (context: string) =>
  [...context.matchAll(/^\d+\. (\S+) \(/gm)].map(([, path]) => path);

const file = (path: string, added: string[], removed: string[] = []) =>
  [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${removed.length} +1,${added.length} @@`,
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ].join('\n');

const patch = [
  file(
    'src/big.ts',
    Array.from({ length: 300 }, (_, index) => `line ${index}`),
  ),
  file('src/busy.ts', ['one']),
  file('db/migrations/0004_users.sql', ['ALTER TABLE users ADD email text;'], ['-- old note']),
  file('src/server/route.ts', ['export const route = 1;']),
  file('bun.lock', ['lock']),
].join('\n');

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', ...args], {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.com',
      GIT_COMMITTER_NAME: 'Fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.com',
    },
  });

it('counts lines per file, even removed lines that look like headers', async () => {
  const { context } = await createPullChat(source(patch), async () => [])(
    { repository: 'owner/app', number: 7 },
    false,
  );

  expect(context).toContain('db/migrations/0004_users.sql (+1 -1; migration)');
});

it('ranks migrations and public API first, then churn, then size, leaving lockfiles out', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pull-review-'));
  const directory = join(root, 'app');

  try {
    await mkdir(directory);
    git(directory, 'init', '-q');

    for (const round of [1, 2, 3]) {
      await writeFile(join(directory, 'busy.ts'), String(round));
      git(directory, 'add', '.');
      git(directory, 'commit', '-qm', `round ${round}`);
    }

    // oxlint-disable-next-line visor/comments
    // The checkout is a plain directory here, so the busy file's path matches at its root.
    const chat = createPullChat(source(patch.replaceAll('src/busy.ts', 'busy.ts')), async () => [
      { path: directory, name: 'Storefront', color: 'default', icon: 'auto' },
    ]);

    const { context, folder: chosen } = await chat({ repository: 'owner/app', number: 7 }, false);

    expect(spots(context)).toEqual([
      'db/migrations/0004_users.sql',
      'src/server/route.ts',
      'src/big.ts',
      'busy.ts',
    ]);
    expect(context).toContain(
      '1. db/migrations/0004_users.sql (+1 -1; migration): /github/owner/app/pull/7?tab=files&file=db%2Fmigrations%2F0004_users.sql',
    );
    expect(context).toContain('busy.ts (+1 -0; 3 commits in six months)');
    expect(context).not.toContain('cut short');
    expect(chosen).toBe(directory);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('ranks without churn and starts in no directory when no single project holds the repository', async () => {
  const twins = async () => [
    { path: '/code/app', name: 'app' },
    { path: '/work/app', name: 'app' },
  ];

  const chat = await createPullChat(source(patch), twins)(
    { repository: 'owner/app', number: 7 },
    false,
  );

  expect(chat.context).not.toContain('commits in six months');
  expect(chat.folder).toBeUndefined();
});

it('a guided review opens with its own first message and the guide, and an ask with an overview', async () => {
  const chat = createPullChat(source(patch), async () => []);
  const guided = await chat({ repository: 'owner/app', number: 7 }, true);
  const ask = await chat({ repository: 'owner/app', number: 7 }, false);

  expect(guided.content).toStartWith('Guided review of #7 Add email');
  expect(guided.context).toContain('Answer the first message with a guided review');
  expect(ask.content).toStartWith('About #7 Add email');
  expect(ask.context).not.toContain('Answer the first message with a guided review');
});

it('cuts a long description and diff short', async () => {
  const long = file(
    'src/long.ts',
    Array.from({ length: 5000 }, (_, index) => `line ${index}`),
  );

  const chat = createPullChat(source(long, 'x'.repeat(4000)), async () => []);
  const { context } = await chat({ repository: 'owner/app', number: 7 }, false);

  expect(context).toContain(`${'x'.repeat(3000)}…`);
  expect(context).toContain('cut short; read the rest with gh pr diff');
});
