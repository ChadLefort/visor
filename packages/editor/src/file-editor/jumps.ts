/** A place the cursor jumped from or to, counting lines and columns from one. */
export type Jump = { path: string; line: number; column: number };

type JumpList = { entries: Jump[]; index: number; walking: boolean; left?: Jump };

const MAX_JUMPS = 100;
const lists = new Map<string, JumpList>();

const listOf = (folder: string) => {
  const list = lists.get(folder) ?? { entries: [], index: 0, walking: false };

  lists.set(folder, list);

  return list;
};

/** The same place, as far as jumping goes: Vim only keeps one jump for each line. */
export const sameJump = (a: Jump, b: Jump) => a.path === b.path && a.line === b.line;

/** Remembers where a jump left from. A new one drops what was ahead, as a browser's history does. */
export const recordJump = (folder: string, from: Jump) => {
  const list = listOf(folder);
  const kept = list.entries.slice(0, list.index);
  const last = kept.at(-1);

  if (last && sameJump(last, from)) kept.pop();

  kept.push(from);
  list.entries = kept.slice(-MAX_JUMPS);
  list.index = list.entries.length;
};

/** The place before this one. The first step back keeps `here`, so forward can return to it. */
export const jumpBack = (folder: string, here: Jump): Jump | undefined => {
  const list = listOf(folder);

  if (list.index === list.entries.length) {
    const last = list.entries.at(-1);

    if (!last || !sameJump(last, here)) list.entries.push(here);

    list.index = list.entries.length - 1;
  }

  if (list.index === 0) return undefined;

  list.index -= 1;

  return list.entries[list.index];
};

export const jumpForward = (folder: string): Jump | undefined => {
  const list = listOf(folder);

  if (list.index >= list.entries.length - 1) return undefined;

  list.index += 1;

  return list.entries[list.index];
};

/** A step along the list is on its way to another file, so arriving isn't a new jump. */
export const setWalking = (folder: string, walking: boolean) => {
  listOf(folder).walking = walking;
};

/** Where the cursor was as a file closed, in case the next one to open makes that a jump. */
export const leftFile = (folder: string, from: Jump) => {
  listOf(folder).left = from;
};

/** Another file opening is a jump, but the same one opening again, as it can, isn't. */
export const enteredFile = (folder: string, path: string) => {
  const list = listOf(folder);

  if (!list.left || list.left.path === path) return;

  if (!list.walking) recordJump(folder, list.left);

  list.walking = false;
};
