import { afterEach, beforeEach, expect, test, vi } from 'bun:test';

import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';

import { createHarnessWatch } from './harness-watch';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const shell = (initial = 'zsh') => {
  let program = initial;
  const heard: TerminalChatStatus['harness'][] = [];
  const seen: (string | undefined)[] = [];
  const detect = vi.fn(async () => ({ program }));

  const watch = createHarnessWatch(
    detect,
    (status) => heard.push(status.harness),
    (found) => seen.push(found?.program),
  );

  return { watch, detect, heard, seen, run: (next: string) => (program = next) };
};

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
  await wait(1000);

  expect(detect).toHaveBeenCalledTimes(1);
  expect(heard).toEqual(['claude']);
  expect(watch.current()?.harness).toBe('claude');
});

test('an idle shell is never looked at, and a program that streams output is looked at as it starts and after its last output', async () => {
  const { watch, detect, seen, run } = shell();

  await wait(60_000);

  expect(detect).not.toHaveBeenCalled();

  run('make');
  watch.output();

  for (let tick = 0; tick < 50; tick++) {
    await wait(100);
    watch.output();
  }

  expect(seen).toEqual(['make']);

  run('zsh');
  await wait(60_000);

  expect(detect).toHaveBeenCalledTimes(2);
  expect(seen).toEqual(['make', 'zsh']);
});

test('a line ending looks once its keys settle, and other keys never do', async () => {
  const { watch, detect, heard, run } = shell();

  watch.input('cla');
  watch.input('ude');
  await wait(5000);

  expect(detect).not.toHaveBeenCalled();

  run('claude');
  watch.input('\r');
  await wait(100);
  watch.input('\r');
  await wait(1000);

  expect(detect).toHaveBeenCalledTimes(1);
  expect(heard).toEqual(['claude']);

  // Ctrl-C ends an agent without a line ending.
  run('zsh');
  watch.input('\u0003');
  await wait(1000);

  expect(heard).toEqual(['claude', null]);
});

test('a program slow to quit is seen once its last output settles', async () => {
  const { watch, detect, heard, run } = shell('claude');

  watch.output();
  watch.input('\r');
  await wait(300);

  expect(heard).toEqual(['claude']);

  run('zsh');
  await wait(500);
  watch.output();
  await wait(1000);

  expect(heard).toEqual(['claude', null]);
  expect(detect).toHaveBeenCalledTimes(2);
});

test('output after a quiet spell looks again', async () => {
  const { watch, detect, heard, run } = shell();

  watch.output();
  await wait(1000);
  run('codex');
  await wait(5000);
  watch.output();
  watch.output();
  await wait(1000);

  expect(detect).toHaveBeenCalledTimes(2);
  expect(heard).toEqual([null, 'codex']);
});

test('the same harness again tells no one', async () => {
  const { watch, heard } = shell('pi');

  watch.output();
  await wait(1000);
  watch.input('\n');
  await wait(1000);

  expect(heard).toEqual(['pi']);
});

test('a shell that ends reads as no harness, even with a look still on its way', async () => {
  let answer = (_program: string) => {};

  const detect = vi.fn(
    () =>
      new Promise<{ program: string }>((resolve) => {
        answer = (program) => resolve({ program });
      }),
  );

  const heard: TerminalChatStatus['harness'][] = [];
  const watch = createHarnessWatch(detect, (status) => heard.push(status.harness));

  watch.output();
  await wait(1000);
  watch.ended();
  answer('claude');
  await answered();

  expect(heard).toEqual([null]);
});
