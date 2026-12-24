import { expect, test } from 'bun:test';

import {
  canStepFile,
  enteredFile,
  jumpBack,
  jumpForward,
  leftFile,
  recordJump,
  setWalking,
  stepFile,
  watchJumps,
} from './jumps';

let directory = 0;
const nextDirectory = () => `/repo-${(directory += 1)}`;
const at = (path: string, line: number) => ({ path, line, column: 1 });

test('back walks across files, and forward returns to where it started', () => {
  const repo = nextDirectory();

  recordJump(repo, at('a.ts', 10));
  recordJump(repo, at('b.ts', 20));

  expect(jumpBack(repo, at('c.ts', 30))).toEqual(at('b.ts', 20));
  expect(jumpBack(repo, at('b.ts', 20))).toEqual(at('a.ts', 10));
  expect(jumpBack(repo, at('a.ts', 10))).toBeUndefined();
  expect(jumpForward(repo)).toEqual(at('b.ts', 20));
  expect(jumpForward(repo)).toEqual(at('c.ts', 30));
  expect(jumpForward(repo)).toBeUndefined();
});

test('a new jump drops what was ahead', () => {
  const repo = nextDirectory();

  recordJump(repo, at('a.ts', 1));
  recordJump(repo, at('b.ts', 2));
  jumpBack(repo, at('c.ts', 3));
  jumpBack(repo, at('b.ts', 2));
  recordJump(repo, at('a.ts', 1));

  expect(jumpForward(repo)).toBeUndefined();
  expect(jumpBack(repo, at('d.ts', 4))).toEqual(at('a.ts', 1));
  expect(jumpBack(repo, at('a.ts', 1))).toBeUndefined();
});

test('standing where the last jump left from doesn’t count as another step', () => {
  const repo = nextDirectory();

  recordJump(repo, at('a.ts', 1));
  recordJump(repo, at('b.ts', 2));
  recordJump(repo, at('b.ts', 2));

  expect(jumpBack(repo, at('b.ts', 2))).toEqual(at('a.ts', 1));
});

test('with nowhere to go, back says so and forward stays put', () => {
  const repo = nextDirectory();

  expect(jumpBack(repo, at('a.ts', 1))).toBeUndefined();
  expect(jumpForward(repo)).toBeUndefined();
});

test('opening another file is a jump, unless it’s a step along the list', () => {
  const repo = nextDirectory();

  leftFile(repo, at('a.ts', 1));
  enteredFile(repo, 'b.ts', () => at('b.ts', 1));

  expect(jumpBack(repo, at('b.ts', 2))).toEqual(at('a.ts', 1));

  setWalking(repo, true);
  leftFile(repo, at('b.ts', 2));
  enteredFile(repo, 'a.ts', () => at('a.ts', 1));

  expect(jumpForward(repo)).toEqual(at('b.ts', 2));
});

test('the same file opening again isn’t a jump, and neither ends a step along the list', () => {
  const repo = nextDirectory();

  recordJump(repo, at('a.ts', 1));
  jumpBack(repo, at('b.ts', 2));
  setWalking(repo, true);
  leftFile(repo, at('b.ts', 2));
  enteredFile(repo, 'a.ts', () => at('a.ts', 1));
  leftFile(repo, at('a.ts', 1));
  enteredFile(repo, 'a.ts', () => at('a.ts', 1));

  expect(jumpForward(repo)).toEqual(at('b.ts', 2));
});

test('each directory has its own list', () => {
  const one = nextDirectory();
  const two = nextDirectory();

  recordJump(one, at('a.ts', 1));

  expect(jumpBack(two, at('b.ts', 2))).toBeUndefined();
  expect(jumpBack(one, at('c.ts', 3))).toEqual(at('a.ts', 1));
});

const visit = (repo: string, ...places: ReturnType<typeof at>[]) => {
  for (const place of places) {
    enteredFile(repo, place.path, () => place);
    leftFile(repo, place);
  }

  const last = places.at(-1);

  if (last) enteredFile(repo, last.path, () => last);
};

const step = (direction: 'back' | 'forward', from: string, gone?: string) => ({
  direction,
  from,
  canOpen: (path: string) => path !== gone,
});

test('files step back and forward in the order they were shown, each at its place', () => {
  const repo = nextDirectory();

  visit(repo, at('a.ts', 10), at('b.ts', 20), at('c.ts', 30));

  expect(canStepFile(repo, step('forward', 'c.ts'))).toBe(false);
  expect(stepFile(repo, step('back', 'c.ts'))).toEqual(at('b.ts', 20));
  expect(stepFile(repo, step('back', 'b.ts'))).toEqual(at('a.ts', 10));
  expect(canStepFile(repo, step('back', 'a.ts'))).toBe(false);
  expect(stepFile(repo, step('forward', 'a.ts'))).toEqual(at('b.ts', 20));
  expect(stepFile(repo, step('forward', 'b.ts'))).toEqual(at('c.ts', 30));
  expect(stepFile(repo, step('forward', 'c.ts'))).toBeUndefined();
});

test('a step between files passes the jumps inside one and comes back to where it was left', () => {
  const repo = nextDirectory();

  visit(repo, at('a.ts', 1));
  recordJump(repo, at('a.ts', 1));
  leftFile(repo, at('a.ts', 80));
  enteredFile(repo, 'b.ts', () => at('b.ts', 5));

  expect(stepFile(repo, step('back', 'b.ts'))).toEqual(at('a.ts', 80));
  expect(canStepFile(repo, step('back', 'a.ts'))).toBe(false);

  leftFile(repo, at('b.ts', 5));
  enteredFile(repo, 'a.ts', () => at('a.ts', 44));

  expect(stepFile(repo, step('forward', 'a.ts'))).toEqual(at('b.ts', 5));
  expect(stepFile(repo, step('back', 'b.ts'))).toEqual(at('a.ts', 44));
});

test('a deleted file is stepped over', () => {
  const repo = nextDirectory();

  visit(repo, at('a.ts', 1), at('b.ts', 2), at('c.ts', 3));

  expect(stepFile(repo, step('back', 'c.ts', 'b.ts'))).toEqual(at('a.ts', 1));
  expect(canStepFile(repo, step('back', 'b.ts', 'a.ts'))).toBe(false);
});

test('opening a file after stepping back drops the files ahead, and says the list changed', () => {
  const repo = nextDirectory();
  let changes = 0;

  visit(repo, at('a.ts', 1), at('b.ts', 2));

  const stop = watchJumps(() => {
    changes += 1;
  });

  stepFile(repo, step('back', 'b.ts'));
  leftFile(repo, at('b.ts', 2));
  enteredFile(repo, 'a.ts', () => at('a.ts', 1));
  leftFile(repo, at('a.ts', 1));
  enteredFile(repo, 'd.ts', () => at('d.ts', 1));
  stop();

  expect(canStepFile(repo, step('forward', 'd.ts'))).toBe(false);
  expect(stepFile(repo, step('back', 'd.ts'))).toEqual(at('a.ts', 1));
  expect(changes).toBe(2);
});
