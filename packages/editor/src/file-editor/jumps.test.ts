import { expect, test } from 'bun:test';

import { enteredFile, jumpBack, jumpForward, leftFile, recordJump, setWalking } from './jumps';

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
  enteredFile(repo, 'b.ts');

  expect(jumpBack(repo, at('b.ts', 2))).toEqual(at('a.ts', 1));

  setWalking(repo, true);
  leftFile(repo, at('b.ts', 2));
  enteredFile(repo, 'a.ts');

  expect(jumpForward(repo)).toEqual(at('b.ts', 2));
});

test('the same file opening again isn’t a jump, and neither ends a step along the list', () => {
  const repo = nextDirectory();

  recordJump(repo, at('a.ts', 1));
  jumpBack(repo, at('b.ts', 2));
  setWalking(repo, true);
  leftFile(repo, at('b.ts', 2));
  enteredFile(repo, 'a.ts');
  leftFile(repo, at('a.ts', 1));
  enteredFile(repo, 'a.ts');

  expect(jumpForward(repo)).toEqual(at('b.ts', 2));
});

test('each directory has its own list', () => {
  const one = nextDirectory();
  const two = nextDirectory();

  recordJump(one, at('a.ts', 1));

  expect(jumpBack(two, at('b.ts', 2))).toBeUndefined();
  expect(jumpBack(one, at('c.ts', 3))).toEqual(at('a.ts', 1));
});
