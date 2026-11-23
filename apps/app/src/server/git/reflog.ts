import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { GitUndoEntry } from '@visor/shared/git';

import type { Git } from './run';

/**
 * Every history change Visor makes is written to the reflog as "visor <id> <kind> [<summary>]",
 * through GIT_REFLOG_ACTION for Git's own commands and update-ref's message otherwise. Undo reads
 * them back from there, so it needs no store of its own and outlives a restart.
 */
const TAG = /^visor ([0-9a-z]+) ([a-z-]+(?::[0-9a-z]+)?) \[(.*?)\]/;

export const DELETED = 'refs/visor/deleted';

const KEPT_MS = 30 * 24 * 60 * 60_000;
const LISTED = 20;

export type Tag = { id: string; message: string; env: Record<string, string> };

export const tag = (kind: string, summary: string): Tag => {
  const id = `${Date.now().toString(36)}${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
  const message = `visor ${id} ${kind} [${summary.replace(/[\]\n]/g, ' ')}]`;

  return { id, message, env: { GIT_REFLOG_ACTION: message } };
};

/** When an id was made, as `tag` writes them. */
export const tagTime = (id: string) => parseInt(id.slice(0, 8), 36);

const ZERO = /^0+$/;

type Move = { ref: string; before?: string; after?: string };

type Entry = { id: string; kind: string; summary: string; at: number; moves: Map<string, Move> };

// Reflog lines: old and new ids, who and when, a tab, then the message.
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
    const entry = entries.get(id) ?? { id, kind, summary, at, moves: new Map() };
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

const logsUnder = async (root: string, folder: string) => {
  const found: string[] = [];

  try {
    for await (const path of new Bun.Glob('**').scan({ cwd: join(root, 'logs', folder) }))
      found.push(path);
  } catch {
    // No ref here has a reflog yet.
  }

  return found;
};

// A deleted branch's marker stands in for the branch's own reflog, which Git removed with it.
const asBranch = (move: Move): Move => {
  const branch = move.ref
    .slice(DELETED.length + 1)
    .split('/')
    .slice(0, -1)
    .join('/');

  return { ref: `refs/heads/${branch}`, before: move.after };
};

const movesOf = (entry: Entry) => {
  const moves = [...entry.moves.values()];
  const branches = moves.filter((move) => move.ref !== 'HEAD');

  return (branches.length ? branches : moves).map((move) =>
    move.ref.startsWith(`${DELETED}/`) ? asBranch(move) : move,
  );
};

const current = async (git: Git, ref: string) => {
  const found = await git.run(['rev-parse', '--verify', '--quiet', ref], { timeout: 15_000 });

  return found.ok ? found.stdout.trim() : undefined;
};

const blockedBy = async (git: Git, moves: Move[], elsewhere: ReadonlyMap<string, string>) => {
  for (const move of moves) {
    const worktree = elsewhere.get(move.ref);

    if (worktree) return `It's checked out in ${worktree}.`;

    if ((await current(git, move.ref)) !== move.after)
      return `${move.ref.replace(/^refs\/heads\//, '')} moved since.`;
  }

  return undefined;
};

export type UndoEntry = GitUndoEntry & { kind: string };

/**
 * Visor's recent history changes in this repository, newest first, each with what undo restores.
 * `elsewhere` names the branches other worktrees have checked out, which undo leaves alone.
 */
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

  for (const folder of ['refs/heads', DELETED])
    for (const path of await logsUnder(common, folder))
      await readLog(join(common, 'logs', folder, path), `${folder}/${path}`, entries);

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
