import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { GitFileChange, GitOperation, GitStatus } from '@visor/shared/git';

import { filterOverrides } from '@/server/processes/git';
import { defaultBranch } from '@/server/workspaces/git-policy';

import type { Git } from './run';

const CHANGES: Record<string, GitFileChange['change']> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'typechange',
};

type Counts = Map<string, { added?: number; removed?: number }>;

// `git diff --numstat -z`: counts, a tab, then the path, or an empty path and the old and new ones.
// A binary file counts as "-".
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

// `# branch.*` headers: HEAD's commit and branch, and how far it is from its upstream.
const readHeader = (entries: Entries, fields: string[], upstream: { name?: string }) => {
  const [header, ...value] = fields;

  if (header === 'branch.oid' && value[0] !== '(initial)') entries.head = value[0];
  else if (header === 'branch.head' && value[0] !== '(detached)') entries.branch = value.join(' ');
  else if (header === 'branch.upstream') upstream.name = value.join(' ');
  else if (header === 'branch.ab' && upstream.name)
    entries.upstream = {
      name: upstream.name,
      ahead: Number(value[0].slice(1)),
      behind: Number(value[1].slice(1)),
    };
};

// An ordinary or renamed path's record: X is the index's change, Y the working tree's.
const readChanged = (entries: Entries, kind: string, fields: string[], oldPath?: string) => {
  const [xy] = fields;
  const path = fields.slice(kind === '1' ? 7 : 8).join(' ');
  const index = CHANGES[xy[0]];
  const tree = CHANGES[xy[1]];

  if (index) entries.staged.push({ path, ...(oldPath ? { oldPath } : {}), change: index });

  if (tree) entries.unstaged.push({ path, change: tree });
};

// `git status --porcelain=v2 -z --branch`: headers, then one record per path. A rename's record is
// followed by the path it came from.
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

// The first branch pointing at a commit, else the commit's short id.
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

/** The rebase, merge, cherry-pick or revert waiting in the checkout, if one is. */
export const readOperation = async (
  git: Git,
  conflicts: string[],
): Promise<GitOperation | null> => {
  const gitDir = (await git.read(['rev-parse', '--absolute-git-dir'])).trim();

  for (const folder of ['rebase-merge', 'rebase-apply']) {
    const place = join(gitDir, folder);

    if (!(await exists(place))) continue;

    const merge = folder === 'rebase-merge';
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

// How far the branch is from the default branch, and where it left it.
const fromDefault = async (git: Git, branch: string | null, head: string | null) => {
  const main = await defaultBranch(git.checkout);

  if (!main || !head || branch === main.name) return { main, distance: null, forkPoint: null };

  const [counts, base] = await Promise.all([
    git.run(['rev-list', '--left-right', '--count', `${main.ref}...HEAD`], { timeout: 15_000 }),
    git.run(['merge-base', main.ref, 'HEAD'], { timeout: 15_000 }),
  ]);

  if (!counts.ok) return { main, distance: null, forkPoint: null };

  const [behind, ahead] = counts.stdout.trim().split(/\s+/).map(Number);

  return {
    main,
    distance: { name: main.name, ahead, behind },
    forkPoint: base.ok ? base.stdout.trim() : null,
  };
};

/** Where the checkout stands, its staged and unstaged files, and who's working in it. */
export const readStatus = async (git: Git, agents: string[]): Promise<GitStatus> => {
  const overrides = filterOverrides(await git.read(['config', '--null', '--name-only', '--list']));

  const [status, staged, unstaged, remotes] = await Promise.all([
    git.read(['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all']),
    git.read([...overrides, 'diff', '--cached', '--numstat', '-z', '--find-renames']),
    git.read([...overrides, 'diff', '--numstat', '-z', '--no-renames']),
    git.read(['remote']),
  ]);

  const entries = parseStatus(status);
  const { main, distance, forkPoint } = await fromDefault(git, entries.branch, entries.head);

  return {
    branch: entries.branch,
    head: entries.head,
    defaultBranch: main?.name ?? null,
    upstream: entries.upstream ?? null,
    main: distance,
    forkPoint,
    remotes: remotes.split('\n').filter(Boolean),
    operation: await readOperation(git, entries.conflicts),
    staged: counted(entries.staged, parseNumstat(staged)),
    unstaged: counted(entries.unstaged, parseNumstat(unstaged)),
    agents,
  };
};
