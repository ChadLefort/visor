// Writes packages/shared/src/git.fixtures.json, the Git panel's answers on the demo repository that
// the web's and the iPhone app's tests decode: `bun apps/app/src/demo/git-fixtures.ts`.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { commitScope } from '@visor/shared/diff-scopes';
import type { GitTarget } from '@visor/shared/git';
import { type TicketState } from '@visor/shared/types';

import { createAvatars } from '@/server/git/avatars';
import { createGit } from '@/server/git/service';
import { readWorkspaceDiff } from '@/server/workspaces/diff';

import { demoAvatarRows } from './avatars';
import { createDemoGithub } from './github';
import { createDemoRepository } from './workspace';

export const GIT_FIXTURES = resolve(
  import.meta.dir,
  '../../../../packages/shared/src/git.fixtures.json',
);

const BRANCH = 'TEST-431-add-greeting-banner';

const SIGNED = {
  GIT_AUTHOR_NAME: 'Chell Johnson',
  GIT_AUTHOR_EMAIL: 'chell.johnson@aperture.example',
  GIT_AUTHOR_DATE: '2026-11-22T16:00:00Z',
  GIT_COMMITTER_NAME: 'Chell Johnson',
  GIT_COMMITTER_EMAIL: 'chell.johnson@aperture.example',
  GIT_COMMITTER_DATE: '2026-11-22T16:00:00Z',
};

const gitAt = (path: string, ...args: string[]) => {
  const result = Bun.spawnSync(['git', '-C', path, ...args], {
    env: { ...process.env, ...SIGNED },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  if (result.exitCode) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);

  return result.stdout.toString().trim();
};

// What changes from run to run: where it ran, and the ids and tokens Visor makes up.
const steady = (root: string, value: unknown) =>
  JSON.parse(
    JSON.stringify(value)
      .replaceAll(root, '/demo')
      .replace(/"confirm":"[^"]+"/g, '"confirm":"confirm-token"')
      .replace(/"undo":"[^"]+"/g, '"undo":"undo-id"')
      .replace(/"cursor":"[^"]+"/g, '"cursor":"next-page"')
      .replace(/"capturedAt":"[^"]+"/g, '"capturedAt":"2026-11-22T16:00:00.000Z"'),
  );

// Someone else pushes to TEST-431's branch, so it and its upstream have both moved on.
const pushElsewhere = (repository: string) => {
  const upstream = `origin/${BRANCH}`;

  const commit = gitAt(
    repository,
    'commit-tree',
    `${upstream}^{tree}`,
    '-p',
    upstream,
    '-m',
    'TEST-431: Tweak the banner styles',
  );

  gitAt(repository, 'push', '-q', 'origin', `${commit}:refs/heads/${BRANCH}`);
};

// A branch that changes the greeting TEST-431 changes too, so rebasing onto it conflicts.
const conflictingBranch = async (repository: string, worktree: string) => {
  gitAt(repository, 'branch', 'TEST-433-sign-in-copy', 'main');
  gitAt(worktree, 'switch', '-q', 'TEST-433-sign-in-copy');
  await Bun.write(
    join(worktree, 'src/greeting.ts'),
    'export const greeting = (name: string) => `Hi, ${name}`;\n',
  );
  gitAt(worktree, 'commit', '-q', '-am', 'TEST-433: Say hi');
  gitAt(worktree, 'switch', '-q', BRANCH);
};

type Panel = ReturnType<typeof createGit>;

// Uncommitted work in TEST-431's worktree, and a commit of it refused while an agent works, stopped
// by a hook, then made.
const changesAndCommits = async (git: Panel, busy: Panel, repository: string, worktree: string) => {
  const target = { key: 'TEST-431' };

  await Bun.write(join(worktree, 'src/banner.ts'), "export const banner = () => 'Hello';\n");
  await Bun.write(
    join(worktree, 'index.html'),
    (await Bun.file(join(worktree, 'index.html')).text()).replace(
      'Welcome',
      'Welcome, test subject',
    ),
  );
  await Bun.write(join(worktree, 'notes.md'), 'Ask about the cake.\n');
  gitAt(worktree, 'add', 'src/banner.ts');

  const status = await git.status(target);
  const file = await git.file(target, 'index.html', 'unstaged');
  const commitAction = { kind: 'commit', message: 'TEST-431: Add the banner' } as const;

  const refused = await busy.action(target, {
    action: commitAction,
    override: false,
  });

  await Bun.write(
    join(repository, '.git/hooks/pre-commit'),
    '#!/bin/sh\necho "Lint found 2 problems in src/banner.ts" >&2\nexit 1\n',
  );
  Bun.spawnSync(['chmod', '+x', join(repository, '.git/hooks/pre-commit')]);

  const failed = await git.action(target, { action: commitAction, override: false });

  await rm(join(repository, '.git/hooks/pre-commit'));

  const done = await git.action(target, { action: commitAction, override: false });

  return { status, file, refused, failed, done };
};

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };

// Ask Visor about a commit, and which of a message's ids name one: a short id, a whole one, and one
// that names nothing here.
const askAndResolve = async (git: ReturnType<typeof createGit>, commit: string, short: string) => {
  const target = { key: 'TEST-431' };
  const explain = { intent: 'explain', commit } as const;
  const resolve = { hashes: [short, commit, 'abcdef0123'] };

  return {
    explain: { request: explain, answer: await git.ask(target, explain, OWNER) },
    resolve: { request: resolve, answer: await git.resolve(target, resolve.hashes) },
  };
};

// TEST-431's ticket, working in the worktree, as a chat's diff reads it.
const demoTicket = (workspace: string): TicketState => ({
  key: 'TEST-431',
  source: 'jira',
  kind: 'coding',
  summary: 'Greet test subjects by name',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'running',
  stage: 'implement',
  results: [],
  workspace,
  createdAt: '2026-11-22T16:00:00.000Z',
  updatedAt: '2026-11-22T16:00:00.000Z',
});

// The diff from a commit in its history to the working tree, and from one the checkout lacks.
const compareWith = async (worktree: string, short: string) => {
  const scope = commitScope(short);
  const missing = commitScope('0123456789abc');

  return {
    scope,
    answer: await readWorkspaceDiff(demoTicket(worktree), scope),
    missing: { scope: missing, answer: await readWorkspaceDiff(demoTicket(worktree), missing) },
  };
};

// The Git panel on the worktree, with these agents working in it, noting what it asks Visor.
const panelAt = (root: string, worktree: string, agents: string[], prompts: string[]) =>
  createGit({
    checkoutOf: async (target: GitTarget) => ({
      path: worktree,
      ...('key' in target ? { key: target.key } : {}),
    }),
    agentsIn: async () => agents,
    ask: async ({ key }, prompt) => {
      prompts.push(prompt);

      return key ?? 'chat-1';
    },
    passes: join(root, 'passes'),
    avatars: createAvatars({
      rows: demoAvatarRows(),
      github: createDemoGithub({}),
      folder: join(root, 'avatars'),
    }),
    // A throwaway repository's discards needn't be kept.
    trash: async (paths) => {
      await Promise.all(paths.map((path) => rm(path, { force: true })));
    },
  });

/** Runs the Git panel on a fresh demo repository and gives each answer the fixtures hold. */
export const captureGitFixtures = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-git-fixtures-'));

  try {
    const repository = join(root, 'test-chambers');
    const worktree = join(root, 'test-chambers.worktrees', BRANCH);

    await createDemoRepository(repository);
    gitAt(repository, 'worktree', 'add', '-q', worktree, BRANCH);

    const prompts: string[] = [];

    const panel = (agents: string[]) => panelAt(root, worktree, agents, prompts);

    const git = panel([]);
    const target = { key: 'TEST-431' };
    const merge = gitAt(repository, 'rev-parse', 'main');
    const commit = await git.commit(target, merge);
    const refs = await git.refs(target, { kind: 'branch', query: '' });

    pushElsewhere(repository);
    await conflictingBranch(repository, worktree);

    const all = { scope: 'all', lanes: 2, remotes: true, others: 'dim' } as const;
    const graph = await git.graph(target, all);
    const found = graph.rows[2];

    const graphs = {
      search: await git.graph(target, { ...all, query: found.short }),
      focus: await git.graph(target, { ...all, focus: 'TEST-433-sign-in-copy' }),
      author: await git.graph(target, { ...all, author: found.author.email, others: 'hide' }),
    };

    const authors = await git.authors(target, { query: '' });
    const asks = await askAndResolve(git, merge, found.short);

    const previews = {
      rebase: await git.preview(target, { kind: 'rebase', onto: 'TEST-433-sign-in-copy' }),
      deleteBranch: await git.preview(target, {
        kind: 'branch-delete',
        name: 'TEST-433-sign-in-copy',
      }),
      pull: await git.preview(target, { kind: 'pull' }),
    };

    const stopped = await git.action(target, {
      action: { kind: 'rebase', onto: 'TEST-433-sign-in-copy' },
      confirm: previews.rebase.confirm,
      override: false,
    });

    const stoppedStatus = await git.status(target);

    await git.action(target, {
      action: { kind: 'abort' },
      confirm: (await git.preview(target, { kind: 'abort' })).confirm,
      override: false,
    });

    const changes = await changesAndCommits(git, panel(['TEST-431']), repository, worktree);
    const compare = await compareWith(worktree, found.short);

    return steady(root, {
      status: changes.status,
      stoppedStatus,
      file: changes.file,
      graph,
      graphs,
      authors,
      commit,
      refs,
      previews,
      results: { done: changes.done, refused: changes.refused, stopped, failed: changes.failed },
      ask: await git.ask(target, { intent: 'resolve' }, OWNER),
      explain: { ...asks.explain, prompt: prompts[0] },
      resolve: asks.resolve,
      compare,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

if (import.meta.main) {
  Object.assign(process.env, SIGNED);
  await Bun.write(GIT_FIXTURES, `${JSON.stringify(await captureGitFixtures(), null, 2)}\n`);
}
