import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import type { GitUndoEntry } from '@visor/shared/git/git';

import { checkedOutElsewhere } from './refs';
import { READ_TIMEOUT_MS } from './run';
import type { Git } from './run';

const TAG = /^visor ([0-9a-z]+) ([a-z-]+(?::[0-9a-z]+)?) \[(.*?)\]/;

export const DELETED = 'refs/visor/deleted';

export const KEPT_MS = 30 * 24 * 60 * 60_000;
const LISTED = 20;

export type Tag = { id: string; message: string; env: Record<string, string> };

export const tag = (kind: string, summary: string): Tag => {
  const id = `${Date.now().toString(36)}${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
  const message = `visor ${id} ${kind} [${summary.replaceAll(/[\]\n]/g, ' ')}]`;

  return { id, message, env: { GIT_REFLOG_ACTION: message } };
};

export const tagTime = (id: string) => Number.parseInt(id.slice(0, 8), 36);

export const deletedRef = (branch: string, id: string) => `${DELETED}/${branch}/${id}`;

export const parseDeletedRef = (ref: string) => {
  if (!ref.startsWith(`${DELETED}/`)) return undefined;

  const parts = ref.slice(DELETED.length + 1).split('/');
  const id = parts.pop() ?? '';

  return { branch: parts.join('/'), id };
};

const ZERO = /^0+$/;

type Move = { ref: string; before?: string; after?: string };

type Entry = { id: string; kind: string; summary: string; at: number; moves: Map<string, Move> };

const readLog = async (path: string, ref: string, entries: Map<string, Entry>) => {
  const kept = await stat(path).then(
    (found) => Date.now() - found.mtimeMs < KEPT_MS,
    () => false,
  );

  if (!kept) return;

  for (const line of (await readFile(path, 'utf8')).split('\n')) {
    const [who, message] = line.split('\t');
    const found = message && TAG.exec(message);

    if (!found) continue;

    const [old, current] = who.split(' ');
    const at = Number(who.split(' ').at(-2)) * 1000;
    const [, id, kind, summary] = found;

    const entry: Entry = entries.get(id) ?? {
      id,
      kind,
      summary,
      at,
      moves: new Map<string, Move>(),
    };

    const move = entry.moves.get(ref);

    entry.at = Math.max(entry.at, at);
    entry.moves.set(ref, {
      ref,
      before: move ? move.before : ZERO.test(old) ? undefined : old,
      after: ZERO.test(current) ? undefined : current,
    });
    entries.set(id, entry);
  }
};

const logsUnder = async (root: string, directory: string) => {
  const found: string[] = [];

  try {
    for await (const path of new Bun.Glob('**').scan({ cwd: join(root, 'logs', directory) })) {
      found.push(path);
    }
  } catch (error) {
    if (!isMissing(error)) throw error;
  }

  return found;
};

// Git deletes a branch's own reflog with the branch, so the marker reflog stands in for it.
const asBranch = (move: Move): Move => {
  const parsed = parseDeletedRef(move.ref);

  return parsed ? { ref: `refs/heads/${parsed.branch}`, before: move.after } : move;
};

const movesOf = (entry: Entry) => {
  const moves = [...entry.moves.values()];
  const branches = moves.filter((move) => move.ref !== 'HEAD');

  return (branches.length ? branches : moves).map(asBranch);
};

const current = async (git: Git, ref: string) => {
  const found = await git.run(['rev-parse', '--verify', '--quiet', ref], {
    timeout: READ_TIMEOUT_MS,
  });

  return found.ok ? found.stdout.trim() : undefined;
};

const blockedBy = async (git: Git, moves: Move[], elsewhere: ReadonlyMap<string, string>) => {
  for (const move of moves) {
    const blocked = checkedOutElsewhere(elsewhere.get(move.ref));

    if (blocked) return blocked;

    if ((await current(git, move.ref)) !== move.after) {
      return `${move.ref.replace(/^refs\/heads\//, '')} moved since.`;
    }
  }

  return undefined;
};

export type UndoEntry = GitUndoEntry & { kind: string };

export const readUndo = async (
  git: Git,
  elsewhere: ReadonlyMap<string, string>,
): Promise<UndoEntry[]> => {
  const [gitDir, common] = (
    await git.read([
      'rev-parse',
      '--absolute-git-dir',
      '--path-format=absolute',
      '--git-common-dir',
    ])
  )
    .trim()
    .split('\n');

  const entries = new Map<string, Entry>();

  await readLog(join(gitDir, 'logs', 'HEAD'), 'HEAD', entries);

  for (const directory of ['refs/heads', DELETED]) {
    for (const path of await logsUnder(common, directory)) {
      await readLog(join(common, 'logs', directory, path), `${directory}/${path}`, entries);
    }
  }

  const undone = new Set(
    [...entries.values()].flatMap((entry) =>
      entry.kind.startsWith('undo:') ? [entry.kind.slice(5)] : [],
    ),
  );

  const listed = [...entries.values()]
    .filter((entry) => !undone.has(entry.id))
    .toSorted((a, b) => b.at - a.at || b.id.localeCompare(a.id))
    .slice(0, LISTED);

  return Promise.all(
    listed.map(async (entry) => {
      const moves = movesOf(entry);
      const blocked = await blockedBy(git, moves, elsewhere);

      return {
        id: entry.id,
        kind: entry.kind,
        summary: entry.summary,
        at: new Date(entry.at).toISOString(),
        moves,
        ...(blocked ? { blocked } : {}),
      };
    }),
  );
};
