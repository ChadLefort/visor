import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { GitFileChange, GitOperation, GitStatus } from '@visor/shared/git/git';
import { LRUCache } from 'lru-cache';

import { defaultBranch } from '~/server/workspaces/git-policy';

import { gitIn, READ_TIMEOUT_MS, readFilterOverrides } from './run';
import type { Git } from './run';

export const CHANGE_KINDS: Record<string, GitFileChange['change']> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'typechange',
};

type Counts = Map<string, { added?: number; removed?: number }>;

// `git diff --numstat -z`: binary files report "-" and renames emit an empty path then old and new.
export const parseNumstat = (output: string): Counts => {
  const counts: Counts = new Map();
  const fields = output.split('\0');

  for (let at = 0; at < fields.length; at++) {
    const [added, removed, path] = fields[at].split('\t');

    if (path === undefined) continue;

    const named = path || fields[(at += 2)];
    const binary = added === '-';

    counts.set(named, binary ? {} : { added: Number(added), removed: Number(removed) });
  }

  return counts;
};

type Entries = {
  branch: string | null;
  head: string | null;
  upstream?: { name: string; ahead: number; behind: number };
  staged: GitFileChange[];
  unstaged: GitFileChange[];
  conflicts: string[];
};

const readHeader = (entries: Entries, fields: string[], upstream: { name?: string }) => {
  const [header, ...value] = fields;

  if (header === 'branch.oid' && value[0] !== '(initial)') entries.head = value[0];
  else if (header === 'branch.head' && value[0] !== '(detached)') entries.branch = value.join(' ');
  else if (header === 'branch.upstream') upstream.name = value.join(' ');
  else if (header === 'branch.ab' && upstream.name) {
    entries.upstream = {
      name: upstream.name,
      ahead: Number(value[0].slice(1)),
      behind: Number(value[1].slice(1)),
    };
  }
};

const readChanged = (entries: Entries, kind: string, fields: string[], oldPath?: string) => {
  const [xy] = fields;
  const path = fields.slice(kind === '1' ? 7 : 8).join(' ');
  const index = CHANGE_KINDS[xy[0]];
  const tree = CHANGE_KINDS[xy[1]];

  if (index) entries.staged.push({ path, ...(oldPath ? { oldPath } : {}), change: index });

  if (tree) entries.unstaged.push({ path, change: tree });
};

// `git status --porcelain=v2 -z`: rename records ('2') are followed by their source path record.
const parseStatus = (output: string): Entries => {
  const entries: Entries = { branch: null, head: null, staged: [], unstaged: [], conflicts: [] };
  const records = output.split('\0');
  const upstream: { name?: string } = {};

  for (let at = 0; at < records.length; at++) {
    const record = records[at];
    const [kind, ...fields] = record.split(' ');

    if (kind === '#') readHeader(entries, fields, upstream);
    else if (kind === '?') entries.unstaged.push({ path: record.slice(2), change: 'untracked' });
    else if (kind === 'u') {
      const path = fields.slice(9).join(' ');

      entries.conflicts.push(path);
      entries.unstaged.push({ path, change: 'conflicted' });
    } else if (kind === '1') readChanged(entries, kind, fields);
    else if (kind === '2') readChanged(entries, kind, fields, records[++at]);
  }

  return entries;
};

const counted = (changes: GitFileChange[], counts: Counts) =>
  changes.map((change) => ({ ...change, ...counts.get(change.path) }));

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

const text = (path: string) =>
  readFile(path, 'utf8').then(
    (value) => value.trim(),
    () => '',
  );

const nameOf = async (git: Git, commit: string) => {
  if (!commit) return undefined;

  const names = await git.read([
    'for-each-ref',
    '--points-at',
    commit,
    '--format=%(refname:short)',
    'refs/heads',
    'refs/remotes',
  ]);

  return names.split('\n')[0] || commit.slice(0, 7);
};

export const readOperation = async (
  git: Git,
  conflicts: string[],
  knownGitDir?: string,
): Promise<GitOperation | null> => {
  const gitDir = knownGitDir ?? (await git.read(['rev-parse', '--absolute-git-dir'])).trim();

  for (const directory of ['rebase-merge', 'rebase-apply']) {
    const place = join(gitDir, directory);

    if (!(await exists(place))) continue;

    const merge = directory === 'rebase-merge';
    const step = Number(await text(join(place, merge ? 'msgnum' : 'next')));
    const total = Number(await text(join(place, merge ? 'end' : 'last')));

    return {
      kind: 'rebase',
      onto: await nameOf(git, await text(join(place, 'onto'))),
      conflicts,
      ...(step && total ? { step, total } : {}),
    };
  }

  for (const [file, kind] of [
    ['MERGE_HEAD', 'merge'],
    ['CHERRY_PICK_HEAD', 'cherry-pick'],
    ['REVERT_HEAD', 'revert'],
  ] as const) {
    const commit = await text(join(gitDir, file));

    if (commit) return { kind, onto: await nameOf(git, commit.split('\n')[0]), conflicts };
  }

  return null;
};

type DefaultBranch = NonNullable<Awaited<ReturnType<typeof defaultBranch>>>;

const defaults = new LRUCache<string, DefaultBranch>({ max: 64, ttl: 30_000 });

const defaultOf = async (checkout: string) => {
  const known = defaults.get(checkout);

  if (known) return known;

  const main = await defaultBranch(checkout);

  if (main) defaults.set(checkout, main);

  return main;
};

const fromDefault = async (git: Git, branch: string | null, head: string | null) => {
  const main = await defaultOf(git.checkout);

  if (!main || !head || branch === main.name) return { main, distance: null, forkPoint: null };

  const [counts, base] = await Promise.all([
    git.run(['rev-list', '--left-right', '--count', `${main.ref}...HEAD`], {
      timeout: READ_TIMEOUT_MS,
    }),
    git.run(['merge-base', main.ref, 'HEAD'], { timeout: READ_TIMEOUT_MS }),
  ]);

  if (!counts.ok) return { main, distance: null, forkPoint: null };

  const [behind, ahead] = counts.stdout.trim().split(/\s+/).map(Number);

  return {
    main,
    distance: { name: main.name, ahead, behind },
    forkPoint: base.ok ? base.stdout.trim() : null,
  };
};

const readNumstats = async (git: Git, entries: Entries, env: Record<string, string>) => {
  const needsStaged = entries.staged.length > 0;
  const needsUnstaged = entries.unstaged.some((item) => item.change !== 'untracked');

  if (!needsStaged && !needsUnstaged) return { staged: '', unstaged: '' };

  const [staged, unstaged] = await Promise.all([
    needsStaged
      ? git.read(['diff', '--cached', '--numstat', '-z', '--find-renames'], { env })
      : Promise.resolve(''),
    needsUnstaged
      ? git.read(['diff', '--numstat', '-z', '--no-renames'], { env })
      : Promise.resolve(''),
  ]);

  return { staged, unstaged };
};

export const readStatus = async (git: Git, agents: string[]): Promise<GitStatus> => {
  const env = await readFilterOverrides(git);

  const [status, remotes, rawGitDir] = await Promise.all([
    git.read(['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all'], { env }),
    git.read(['remote']),
    git.read(['rev-parse', '--absolute-git-dir']),
  ]);

  const entries = parseStatus(status);
  const gitDir = rawGitDir.trim();

  const [numstats, { main, distance, forkPoint }, operation] = await Promise.all([
    readNumstats(git, entries, env),
    fromDefault(git, entries.branch, entries.head),
    readOperation(git, entries.conflicts, gitDir),
  ]);

  return {
    branch: entries.branch,
    head: entries.head,
    defaultBranch: main?.name ?? null,
    upstream: entries.upstream ?? null,
    main: distance,
    forkPoint,
    remotes: remotes.split('\n').filter(Boolean),
    operation,
    staged: counted(entries.staged, parseNumstat(numstats.staged)),
    unstaged: counted(entries.unstaged, parseNumstat(numstats.unstaged)),
    agents,
  };
};

export const changedFiles = async (checkout: string) => {
  const git = gitIn(checkout);
  const env = await readFilterOverrides(git);
  const status = await git.read(['status', '--porcelain', '--untracked-files=normal'], { env });

  return status.split('\n').filter(Boolean).length;
};

export const hasUncommittedChanges = (checkout: string): Promise<boolean | undefined> =>
  changedFiles(checkout).then(
    (changed) => changed > 0,
    () => undefined,
  );
