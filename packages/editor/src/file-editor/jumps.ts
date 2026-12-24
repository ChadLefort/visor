export type Jump = { path: string; line: number; column: number };

type OpenFile = { path: string; place: () => Jump };

type JumpList = {
  entries: Jump[];
  index: number;
  walking: boolean;
  left?: Jump;
  open?: OpenFile;
};

const MAX_JUMPS = 100;
const lists = new Map<string, JumpList>();
const watchers = new Set<() => void>();

const listOf = (directory: string) => {
  const list = lists.get(directory) ?? { entries: [], index: 0, walking: false };

  lists.set(directory, list);

  return list;
};

const changed = () => {
  for (const watcher of watchers) watcher();
};

export const watchJumps = (watcher: () => void) => {
  watchers.add(watcher);

  return () => {
    watchers.delete(watcher);
  };
};

export const sameJump = (a: Jump, b: Jump) => a.path === b.path && a.line === b.line;

export const recordJump = (directory: string, from: Jump) => {
  const list = listOf(directory);
  const kept = list.entries.slice(0, list.index);
  const last = kept.at(-1);

  if (last && sameJump(last, from)) kept.pop();

  kept.push(from);
  list.entries = kept.slice(-MAX_JUMPS);
  list.index = list.entries.length;
  changed();
};

export const jumpBack = (directory: string, here: Jump): Jump | undefined => {
  const list = listOf(directory);

  if (list.index === list.entries.length) {
    const last = list.entries.at(-1);

    if (!last || !sameJump(last, here)) list.entries.push(here);

    list.index = list.entries.length - 1;
  }

  if (list.index === 0) return undefined;

  list.index -= 1;
  changed();

  return list.entries[list.index];
};

export const jumpForward = (directory: string): Jump | undefined => {
  const list = listOf(directory);

  if (list.index >= list.entries.length - 1) return undefined;

  list.index += 1;
  changed();

  return list.entries[list.index];
};

export const setWalking = (directory: string, walking: boolean) => {
  listOf(directory).walking = walking;
};

export const leftFile = (directory: string, from: Jump) => {
  const list = listOf(directory);

  list.left = from;

  if (list.open?.path === from.path) list.open = undefined;
};

export const enteredFile = (directory: string, path: string, place: () => Jump) => {
  const list = listOf(directory);

  list.open = { path, place };

  if (!list.left || list.left.path === path) return;

  if (!list.walking) recordJump(directory, list.left);

  list.walking = false;
};

type FileStep = {
  direction: 'back' | 'forward';
  from: string;
  canOpen: (path: string) => boolean;
};

const nextFile = ({ entries, index }: JumpList, { direction, from, canOpen }: FileStep) => {
  const by = direction === 'back' ? -1 : 1;
  let at = index + by;

  for (let entry = entries[at]; entry; entry = entries[at]) {
    if (entry.path !== from && canOpen(entry.path)) break;

    at += by;
  }

  const { path } = entries[at] ?? {};

  if (path === undefined) return undefined;

  // Forward lands where the file was left, past the jumps made inside it.
  while (by > 0 && entries[at + 1]?.path === path) at += 1;

  return at;
};

export const canStepFile = (directory: string, step: FileStep) =>
  nextFile(listOf(directory), step) !== undefined;

/** Steps to another file, past the jumps inside one, and expects the caller to open it. */
export const stepFile = (directory: string, step: FileStep): Jump | undefined => {
  const list = listOf(directory);
  const at = nextFile(list, step);

  if (at === undefined) return undefined;

  const here = list.open?.path === step.from ? list.open.place() : undefined;

  if (here ?? list.index === list.entries.length) {
    list.entries[list.index] = here ?? { path: step.from, line: 1, column: 1 };
  }

  list.index = at;
  list.walking = true;
  changed();

  return list.entries[at];
};
