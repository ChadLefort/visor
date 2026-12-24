import { relative } from 'node:path';

import type { WatchEvent } from '@ff-labs/fff-bun';
import type { CodeChanges } from '@visor/shared/code/code';

// Long enough to gather an agent's burst of writes into one look, short enough to read as live.
const GATHER_MS = 300;
// More than this at once, like switching branches, is "look again" rather than a list.
const MAX_PATHS = 200;

export type ChangeListener = { change: (changes: CodeChanges) => void; ended: () => void };

const createChangeBatch = (root: string) => {
  const changed = new Set<string>();
  const removed = new Set<string>();
  let rescan = false;
  let onlyModified = true;

  const take = (known: ReadonlySet<string>, now: ReadonlySet<string>): CodeChanges => {
    const paths: CodeChanges = {
      changed: [...changed].filter((path) => now.has(path)),
      removed: [...removed].filter((path) => known.has(path) && !now.has(path)),
    };

    const changes: CodeChanges =
      rescan || paths.changed.length + paths.removed.length > MAX_PATHS
        ? { changed: [], removed: [], rescan: true }
        : paths;

    changed.clear();
    removed.clear();
    rescan = false;
    onlyModified = true;

    return changes;
  };

  const noteOne = ({ kind, path, from }: WatchEvent) => {
    const at = relative(root, path);

    if (kind !== 'modified') onlyModified = false;

    if (kind === 'rescan') rescan = true;
    else if (kind === 'removed') removed.add(at);
    else changed.add(at);

    if (from) removed.add(relative(root, from));
  };

  const sameFiles = (known: ReadonlySet<string>) =>
    onlyModified && [...changed].every((path) => known.has(path));

  return { note: noteOne, take, sameFiles };
};

export const createChangeHub = (root: string, listed: () => readonly string[]) => {
  const listeners = new Set<ChangeListener>();
  const batch = createChangeBatch(root);
  let known = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    timer = undefined;

    const now = batch.sameFiles(known) ? known : new Set(listed());
    const changes = batch.take(known, now);

    known = now;

    if (!changes.rescan && !changes.changed.length && !changes.removed.length) return;

    for (const listener of listeners) listener.change(changes);
  };

  return {
    listening: () => listeners.size > 0,
    note: (events: readonly WatchEvent[]) => {
      if (!listeners.size) return;

      for (const event of events) batch.note(event);

      timer ??= setTimeout(flush, GATHER_MS);
    },
    watch: (listener: ChangeListener) => {
      if (!listeners.size) known = new Set(listed());

      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    end: () => {
      clearTimeout(timer);
      timer = undefined;

      for (const listener of listeners) listener.ended();

      listeners.clear();
    },
  };
};
