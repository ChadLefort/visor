import { afterAll, beforeAll } from 'bun:test';
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import type { GitAction, GitActionResult, GitTarget } from '@visor/shared/git/git';

import { createMemorySecretRows } from '~/server/database/secret-rows';

import { createMemoryAvatarRows } from './avatar-rows';
import { createAvatars } from './avatars';
import type { CommitMessageComplete } from './commit-message';
import { createGit } from './service';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Owner',
  GIT_AUTHOR_EMAIL: 'owner@example.com',
  GIT_COMMITTER_NAME: 'Owner',
  GIT_COMMITTER_EMAIL: 'owner@example.com',
};

export const setGitIdentity = (identity: Record<string, string> = IDENTITY) => {
  let saved: [string, string | undefined][] = [];

  beforeAll(() => {
    saved = Object.keys(identity).map((name) => [name, process.env[name]]);
    Object.assign(process.env, identity);
  });

  afterAll(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
};

const made: string[] = [];

export const removeRepos = async () => {
  await Promise.all(made.splice(0).map((root) => rm(root, { recursive: true, force: true })));
};

export const gitAt = (path: string, ...args: string[]) => {
  const settings = ['commit.gpgsign=false', 'maintenance.auto=false', 'gc.auto=0'];

  const result = Bun.spawnSync(
    ['git', '-C', path, ...settings.flatMap((each) => ['-c', each]), ...args],
    { env: { ...process.env, ...IDENTITY }, stdout: 'pipe', stderr: 'pipe' },
  );

  if (result.exitCode) throw new Error(`git ${args.join(' ')}: ${result.stderr.toString()}`);

  return result.stdout.toString().trim();
};

export const writeIn = async (path: string, file: string, content: string) => {
  await mkdir(dirname(join(path, file)), { recursive: true });
  await writeFile(join(path, file), content);
};

export const commitIn = async (path: string, message: string, files: Record<string, string>) => {
  for (const [file, content] of Object.entries(files)) await writeIn(path, file, content);

  gitAt(path, 'add', '-A');
  gitAt(path, 'commit', '-q', '-m', message);

  return gitAt(path, 'rev-parse', 'HEAD');
};

export const makeRepo = async (files: Record<string, string> = { 'README.md': 'hello\n' }) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-git-')));
  const path = join(root, 'repo');

  made.push(root);
  await mkdir(path);
  gitAt(path, 'init', '-q', '-b', 'main');
  await commitIn(path, 'First', files);

  return { root, path };
};

export const gitPanel = (
  passes: string,
  agents: string[] = [],
  complete: CommitMessageComplete = async () => 'Update staged changes',
) => {
  const asked: { path: string; prompt: string }[] = [];
  const trash = join(dirname(passes), 'trash');
  const trashed: string[] = [];

  const git = createGit({
    checkoutOf: async (target: GitTarget) => ({
      path: 'folder' in target ? target.folder : target.key,
    }),
    agentsIn: async () => agents,
    ask: async ({ path }, prompt) => {
      asked.push({ path, prompt });

      return 'chat-1';
    },
    complete,
    passes,
    avatars: createAvatars({
      rows: createMemoryAvatarRows(),
      secret: createMemorySecretRows()('git-avatars'),
      github: async () => new Response(null, { status: 404 }),
      folder: join(dirname(passes), 'avatars'),
    }),
    trash: async (paths) => {
      await mkdir(trash, { recursive: true });

      for (const path of paths) await rename(path, join(trash, basename(path)));

      trashed.push(...paths);
    },
  });

  const confirmed = async (directory: string, action: GitAction): Promise<GitActionResult> => {
    const { confirm } = await git.preview({ folder: directory }, action);

    return git.action({ folder: directory }, { action, confirm, override: false });
  };

  return { git, asked, confirmed, trashed };
};

export const openPanel = async (files?: Record<string, string>) => {
  const { root, path } = await makeRepo(files);
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };

  const act = (action: GitAction) => panel.git.action(directory, { action, override: false });

  const undoLast = async () => {
    const [entry] = (await panel.git.undoList(directory)).entries;

    return panel.git.undo(directory, { id: entry.id, override: false });
  };

  return { root, path, panel, directory, act, undoLast };
};
