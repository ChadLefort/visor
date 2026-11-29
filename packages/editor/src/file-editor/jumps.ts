export type Jump = { path: string; line: number; column: number };

type JumpList = { entries: Jump[]; index: number; walking: boolean; left?: Jump };

const MAX_JUMPS = 100;
const lists = new Map<string, JumpList>();

const listOf = (folder: string) => {
  const list = lists.get(folder) ?? { entries: [], index: 0, walking: false };

  lists.set(folder, list);

  return list;
};

export const sameJump = (a: Jump, b: Jump) => a.path === b.path && a.line === b.line;

export const recordJump = (folder: string, from: Jump) => {
  const list = listOf(folder);
  const kept = list.entries.slice(0, list.index);
  const last = kept.at(-1);

  if (last && sameJump(last, from)) kept.pop();

  kept.push(from);
  list.entries = kept.slice(-MAX_JUMPS);
  list.index = list.entries.length;
};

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

export const setWalking = (folder: string, walking: boolean) => {
  listOf(folder).walking = walking;
};

export const leftFile = (folder: string, from: Jump) => {
  listOf(folder).left = from;
};

export const enteredFile = (folder: string, path: string) => {
  const list = listOf(folder);

  if (!list.left || list.left.path === path) return;

  if (!list.walking) recordJump(folder, list.left);

  list.walking = false;
};
