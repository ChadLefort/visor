import { hunkAsPatch } from '@visor/shared/git/git';
import type { GitFileChange, GitFileDiff, GitHunk } from '@visor/shared/git/git';
import { RequestError } from '@visor/shared/responses';

import { pillsByCommit, readRefs } from './refs';
import { READ_TIMEOUT_MS, readFilterOverrides } from './run';
import type { Git } from './run';
import { CHANGE_KINDS, parseNumstat } from './status';

export const PATCH = [
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

const parseHunks = (path: string, patch: string): Omit<GitFileDiff, 'path' | 'patch'> => {
  const lines = patch.split('\n');
  const first = lines.findIndex((line) => line.startsWith('@@'));
  const head = (first < 0 ? lines : lines.slice(0, first)).join('\n');
  const hunks: GitHunk[] = [];

  for (let at = Math.max(first, 0); first >= 0 && at < lines.length;) {
    let end = at + 1;

    while (end < lines.length && !lines[end].startsWith('@@')) end++;

    const body = lines.slice(at, end);

    while (body.length > 1 && body.at(-1) === '') body.pop();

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

const readFilePatch = async (git: Git, path: string, side: 'staged' | 'unstaged') => {
  const env = await readFilterOverrides(git);

  if (side === 'unstaged' && (await isUntracked(git, path))) {
    const result = await git.run(['diff', ...PATCH, '--no-index', '--', '/dev/null', path], {
      env,
      timeout: READ_TIMEOUT_MS,
    });

    // oxlint-disable-next-line visor/comments
    // --no-index exits 1 when the files differ and 0 when an untracked file is empty.
    if (result.code !== 0 && result.code !== 1) {
      throw new RequestError('unavailable', "Git couldn't read that file.");
    }

    return result.stdout;
  }

  // Unmerged files only have a combined diff against the index, so diff against HEAD instead.
  const conflicted =
    side === 'unstaged' && (await git.read(['ls-files', '--unmerged', '--', path])).length > 0;

  return git.read(
    [
      'diff',
      ...PATCH,
      '--no-renames',
      ...(side === 'staged' ? ['--cached'] : []),
      ...(conflicted ? ['HEAD'] : []),
      '--',
      path,
    ],
    { env },
  );
};

const answer = (path: string, patch: string): GitFileDiff => ({
  path,
  patch,
  ...parseHunks(path, patch),
});

export const readFileDiff = async (git: Git, path: string, side: 'staged' | 'unstaged') =>
  answer(path, await readFilePatch(git, path, side));

export const hunkPatch = async (
  git: Git,
  path: string,
  side: 'staged' | 'unstaged',
  id: string,
) => {
  const { head, hunks } = parseHunks(path, await readFilePatch(git, path, side));
  const hunk = hunks.find((each) => each.id === id);

  return hunk && hunkAsPatch(head, hunk);
};

const parseNameStatus = (output: string) => {
  const fields = output.split('\0');
  const files: GitFileChange[] = [];

  for (let at = 0; at < fields.length - 1;) {
    const status = fields[at++];
    const moved = status.startsWith('R') || status.startsWith('C');
    const oldPath = moved ? fields[at++] : undefined;
    const path = fields[at++];

    files.push({
      path,
      ...(oldPath ? { oldPath } : {}),
      change: CHANGE_KINDS[status[0]] ?? 'modified',
    });
  }

  return files;
};

const FIELDS = ['%H', '%h', '%P', '%an', '%ae', '%aI', '%cn', '%ce', '%s', '%b'].join('%x1f');

const readCommitFields = async (git: Git, id: string) => {
  const shown = await git.run(['show', '-s', `--format=${FIELDS}`, '--end-of-options', id], {
    timeout: READ_TIMEOUT_MS,
  });

  if (!shown.ok) throw new RequestError('not-found', 'That commit is not in this repository.');

  const [commit, short, parents, name, email, date, committerName, committerEmail, subject, body] =
    shown.stdout.split('\u001f');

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

const baseOf = async (git: Git, parents: string[]) =>
  parents[0] ?? (await git.read(['hash-object', '-t', 'tree', '--stdin'], { input: '' })).trim();

const readCommitNames = async (git: Git, base: string, id: string) =>
  parseNameStatus(await git.read(['diff-tree', '-r', '-z', '-M', '--name-status', base, id]));

export const readCommit = async (git: Git, id: string) => {
  const fields = await readCommitFields(git, id);
  const base = await baseOf(git, fields.parents);

  const [names, counts, refs] = await Promise.all([
    readCommitNames(git, base, fields.id),
    git.read(['diff-tree', '-r', '-z', '-M', '--numstat', base, fields.id]),
    readRefs(git),
  ]);

  const numbers = parseNumstat(counts);

  return {
    ...fields,
    pills: pillsByCommit(refs).get(fields.id) ?? [],
    files: names.map((file) => ({ ...file, ...numbers.get(file.path) })),
  };
};

export const readCommitFile = async (git: Git, id: string, path: string) => {
  const commit = await readCommitFields(git, id);
  const base = await baseOf(git, commit.parents);
  const file = (await readCommitNames(git, base, commit.id)).find((each) => each.path === path);

  if (!file) {
    throw new RequestError('invalid-request', 'That commit does not change that file.');
  }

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
