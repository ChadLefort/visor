import type { GitCommit, GitFileChange, GitFileDiff, GitHunk } from '@visor/shared/git';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';

import { filterOverrides } from '@/server/processes/git';

import { pillsByCommit, readRefs } from './refs';
import type { Git } from './run';
import { parseNumstat } from './status';

// Never an external diff, a textconv or a colour, and always the same prefixes.
const PATCH = [
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

type Parsed = { head: string; hunks: (GitHunk & { text: string })[]; binary: boolean };

/** A one-file patch's header and hunks. A hunk's id stays the same while its text does. */
const parseHunks = (path: string, patch: string): Parsed => {
  const lines = patch.split('\n');
  const first = lines.findIndex((line) => line.startsWith('@@'));
  const head = (first < 0 ? lines : lines.slice(0, first)).join('\n');
  const hunks: Parsed['hunks'] = [];

  for (let at = Math.max(first, 0); first >= 0 && at < lines.length;) {
    let end = at + 1;

    while (end < lines.length && !lines[end].startsWith('@@')) end++;

    const body = lines.slice(at, end);

    while (body.length > 1 && body[body.length - 1] === '') body.pop();

    const text = body.join('\n');
    const [, oldStart, oldLines, newStart, newLines] = HUNK.exec(body[0]) ?? [];

    hunks.push({
      id: new Bun.CryptoHasher('sha256').update(`${path}\0${text}`).digest('hex').slice(0, 16),
      header: body[0],
      oldStart: Number(oldStart),
      oldLines: oldLines === undefined ? 1 : Number(oldLines),
      newStart: Number(newStart),
      newLines: newLines === undefined ? 1 : Number(newLines),
      text,
    });
    at = end;
  }

  return { head, hunks, binary: /^Binary files /m.test(head) };
};

const isUntracked = async (git: Git, path: string) =>
  (await git.read(['ls-files', '--others', '--exclude-standard', '-z', '--', path])).length > 0;

/** A file's staged or unstaged diff. An untracked file reads as all added. */
const readFilePatch = async (git: Git, path: string, side: 'staged' | 'unstaged') => {
  const overrides = filterOverrides(await git.read(['config', '--null', '--name-only', '--list']));

  if (side === 'unstaged' && (await isUntracked(git, path))) {
    const result = await git.run(
      [...overrides, 'diff', ...PATCH, '--no-index', '--', '/dev/null', path],
      {
        timeout: 15_000,
      },
    );

    // --no-index answers 1 when the files differ, which a new file always does.
    if (result.code !== 1)
      throw new WorkflowControlError('unavailable', "Git couldn't read that file.");

    return result.stdout;
  }

  // A file a merge or rebase stopped on has no plain diff against the index, only Git's combined
  // one, so it reads against HEAD: the side checked out, then the conflict's markers as added.
  const conflicted =
    side === 'unstaged' && (await git.read(['ls-files', '--unmerged', '--', path])).length > 0;

  return git.read([
    ...overrides,
    'diff',
    ...PATCH,
    '--no-renames',
    ...(side === 'staged' ? ['--cached'] : []),
    ...(conflicted ? ['HEAD'] : []),
    '--',
    path,
  ]);
};

const answer = (path: string, patch: string): GitFileDiff => {
  const { hunks, binary } = parseHunks(path, patch);

  return { path, patch, binary, hunks: hunks.map(({ text: _text, ...hunk }) => hunk) };
};

export const readFileDiff = async (git: Git, path: string, side: 'staged' | 'unstaged') =>
  answer(path, await readFilePatch(git, path, side));

/** One hunk as a patch of its own, for `git apply`, or undefined once it's no longer there. */
export const hunkPatch = async (
  git: Git,
  path: string,
  side: 'staged' | 'unstaged',
  id: string,
) => {
  const { head, hunks } = parseHunks(path, await readFilePatch(git, path, side));
  const hunk = hunks.find((each) => each.id === id);

  return hunk && `${head}\n${hunk.text}\n`;
};

const CHANGE: Record<string, GitFileChange['change']> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'typechange',
};

// `--name-status -z`: a status, then a path, or for a rename or copy the old path and the new one.
const parseNameStatus = (output: string) => {
  const fields = output.split('\0');
  const files: GitFileChange[] = [];

  for (let at = 0; at < fields.length - 1;) {
    const status = fields[at++];
    const moved = status[0] === 'R' || status[0] === 'C';
    const oldPath = moved ? fields[at++] : undefined;
    const path = fields[at++];

    files.push({ path, ...(oldPath ? { oldPath } : {}), change: CHANGE[status[0]] ?? 'modified' });
  }

  return files;
};

const FIELDS = ['%H', '%h', '%P', '%an', '%ae', '%aI', '%cn', '%ce', '%s', '%b'].join('%x1f');

const readCommitFields = async (git: Git, id: string) => {
  const shown = await git.run(['show', '-s', `--format=${FIELDS}`, '--end-of-options', id], {
    timeout: 15_000,
  });

  if (!shown.ok) throw new RequestError('not-found', 'That commit is not in this repository.');

  const [commit, short, parents, name, email, date, committerName, committerEmail, subject, body] =
    shown.stdout.split('\x1f');

  return {
    id: commit,
    short,
    parents: parents ? parents.split(' ') : [],
    author: { name, email },
    date,
    committer: { name: committerName, email: committerEmail },
    subject,
    body: (body ?? '').trim(),
  };
};

// What a commit is compared with: its first parent, or for a root commit, the empty tree.
const baseOf = async (git: Git, parents: string[]) =>
  parents[0] ?? (await git.read(['hash-object', '-t', 'tree', '--stdin'], { input: '' })).trim();

/** A commit with its files against its first parent. */
export const readCommit = async (git: Git, id: string): Promise<GitCommit> => {
  const fields = await readCommitFields(git, id);
  const base = await baseOf(git, fields.parents);

  const [names, counts, refs] = await Promise.all([
    git.read(['diff-tree', '-r', '-z', '-M', '--name-status', base, fields.id]),
    git.read(['diff-tree', '-r', '-z', '-M', '--numstat', base, fields.id]),
    readRefs(git),
  ]);

  const numbers = parseNumstat(counts);

  return {
    ...fields,
    pills: pillsByCommit(refs).get(fields.id) ?? [],
    files: parseNameStatus(names).map((file) => ({ ...file, ...numbers.get(file.path) })),
  };
};

/** One file of a commit, against its first parent, followed across a rename. */
export const readCommitFile = async (git: Git, id: string, path: string) => {
  const commit = await readCommit(git, id);
  const file = commit.files.find((each) => each.path === path);

  if (!file)
    throw new WorkflowControlError('invalid-request', 'That commit does not change that file.');

  const base = await baseOf(git, commit.parents);

  const patch = await git.read([
    'diff',
    ...PATCH,
    '-M',
    base,
    commit.id,
    '--',
    ...(file.oldPath ? [file.oldPath] : []),
    path,
  ]);

  return answer(path, patch);
};
