import { afterEach, beforeEach, expect, test, vi } from 'bun:test';

import type { TerminalChatStatus } from '@visor/shared/terminal-harness';

import { createHarnessWatch } from './harness-watch';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// A shell whose foreground program a test sets, counting each time the watch looks.
const shell = (initial = 'zsh') => {
  let program = initial;
  const heard: TerminalChatStatus['harness'][] = [];
  const detect = vi.fn(async () => program);
  const watch = createHarnessWatch(detect, (status) => heard.push(status.harness));

  return { watch, detect, heard, run: (next: string) => (program = next) };
};

// Lets a detection that has started answer.
const answered = async () => {
  for (let tick = 0; tick < 5; tick++) await Promise.resolve();
};

const wait = async (ms: number) => {
  vi.advanceTimersByTime(ms);
  await answered();
};

test("a new shell's first output looks once, and says what it found", async () => {
  const { watch, detect, heard } = shell('claude');

  expect(watch.current()).toBeUndefined();

  watch.output();
  await wait(1_000);

  expect(detect).toHaveBeenCalledTimes(1);
  expect(heard).toEqual(['claude']);
  expect(watch.current()?.harness).toBe('claude');
});

test('nothing looks again while the shell is idle or a program streams output', async () => {
  const { watch, detect } = shell();

  await wait(60_000);

  expect(detect).not.toHaveBeenCalled();

  watch.output();

  for (let tick = 0; tick < 50; tick++) {
    await wait(100);
    watch.output();
  }

  await wait(60_000);

  // Only the first output after a quiet spell can mean a program came or went.
  expect(detect).toHaveBeenCalledTimes(1);
});

test('a line ending looks once its keys settle, and other keys never do', async () => {
  const { watch, detect, heard, run } = shell();

  watch.input('cla');
  watch.input('ude');
  await wait(5_000);

  expect(detect).not.toHaveBeenCalled();

  run('claude');
  watch.input('\r');
  await wait(100);
  watch.input('\r');
  await wait(1_000);

  expect(detect).toHaveBeenCalledTimes(1);
  expect(heard).toEqual(['claude']);

  // Ctrl-C ends an agent without a line ending.
  run('zsh');
  watch.input('\u0003');
  await wait(1_000);

  expect(heard).toEqual(['claude', null]);
});

test('a program slow to quit is seen once its last output settles', async () => {
  const { watch, detect, heard, run } = shell('claude');

  watch.output();
  watch.input('\r');
  await wait(300);

  // It printed its goodbye but still runs.
  expect(heard).toEqual(['claude']);

  run('zsh');
  await wait(500);
  watch.output();
  await wait(1_000);

  expect(heard).toEqual(['claude', null]);
  expect(detect).toHaveBeenCalledTimes(2);
});

test('output after a quiet spell looks again', async () => {
  const { watch, detect, heard, run } = shell();

  watch.output();
  await wait(1_000);
  run('codex');
  await wait(5_000);
  watch.output();
  watch.output();
  await wait(1_000);

  expect(detect).toHaveBeenCalledTimes(2);
  expect(heard).toEqual([null, 'codex']);
});

test('the same harness again tells no one', async () => {
  const { watch, heard } = shell('pi');

  watch.output();
  await wait(1_000);
  watch.input('\n');
  await wait(1_000);

  expect(heard).toEqual(['pi']);
});

test('a shell that ends reads as no harness, even with a look still on its way', async () => {
  let answer = (_program: string) => {};
  const detect = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)));
  const heard: TerminalChatStatus['harness'][] = [];
  const watch = createHarnessWatch(detect, (status) => heard.push(status.harness));

  watch.output();
  await wait(1_000);
  watch.ended();
  answer('claude');
  await answered();

  expect(heard).toEqual([null]);
});
