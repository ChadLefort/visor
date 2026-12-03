export type Jump = { path: string; line: number; column: number };

type JumpList = { entries: Jump[]; index: number; walking: boolean; left?: Jump };

const MAX_JUMPS = 100;
const lists = new Map<string, JumpList>();

const listOf = (directory: string) => {
  const list = lists.get(directory) ?? { entries: [], index: 0, walking: false };

  lists.set(directory, list);

  return list;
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

  return list.entries[list.index];
};

export const jumpForward = (directory: string): Jump | undefined => {
  const list = listOf(directory);

  if (list.index >= list.entries.length - 1) return undefined;

  list.index += 1;

  return list.entries[list.index];
};

export const setWalking = (directory: string, walking: boolean) => {
  listOf(directory).walking = walking;
};

export const leftFile = (directory: string, from: Jump) => {
  listOf(directory).left = from;
};

export const enteredFile = (directory: string, path: string) => {
  const list = listOf(directory);

  if (!list.left || list.left.path === path) return;

  if (!list.walking) recordJump(directory, list.left);

  list.walking = false;
};
