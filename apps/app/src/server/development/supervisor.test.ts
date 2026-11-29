import { expect, test } from 'bun:test';

import { superviseDevelopment } from './supervisor';

const fixture = () => {
  const messages: string[] = [];
  const children: { open: boolean; stops: number; exit: (code: number) => void }[] = [];

  const supervisor = superviseDevelopment(
    {
      log: (message) => messages.push(message),
      launch: (open) => {
        const exit = Promise.withResolvers<number>();
        const child = { open, stops: 0, exit: exit.resolve };

        children.push(child);

        return {
          exited: exit.promise,
          stop: () => {
            child.stops++;
          },
        };
      },
    },
    true,
  );

  return { supervisor, messages, children };
};

const tick = () =>
  new Promise<void>((resolve) => {
    queueMicrotask(resolve);
  });

test('source changes only warn; explicit restart waits for clean process exit and never reopens a browser', async () => {
  const f = fixture();

  f.supervisor.changed();
  f.supervisor.changed();
  expect(f.messages.filter((message) => message.includes('Backend source changed'))).toHaveLength(
    1,
  );
  expect(f.children).toHaveLength(1);
  expect(f.children[0]?.stops).toBe(0);
  expect(f.messages.join('\n')).toContain('active execution will be interrupted');

  f.supervisor.restart();
  f.supervisor.restart();
  await tick();
  expect(f.children).toHaveLength(1);
  expect(f.children[0]?.stops).toBe(1);
  f.children[0]?.exit(0);
  await tick();
  expect(f.children.map((child) => child.open)).toEqual([true, false]);
  f.supervisor.changed();
  expect(f.messages.filter((message) => message.includes('Backend source changed'))).toHaveLength(
    2,
  );
  f.supervisor.stop();
  f.children[1]?.exit(0);
  expect(await f.supervisor.exited).toBe(0);
});

test('failed shutdown never replaces the process', async () => {
  const f = fixture();

  f.supervisor.restart();
  f.children[0]?.exit(1);
  expect(await f.supervisor.exited).toBe(1);
  expect(f.children).toHaveLength(1);
});

test('stopping during a restart cancels replacement without issuing a second drain', async () => {
  const f = fixture();

  f.supervisor.restart();
  f.supervisor.stop();
  f.supervisor.restart();
  f.children[0]?.exit(0);
  expect(await f.supervisor.exited).toBe(0);
  expect(f.children).toHaveLength(1);
  expect(f.children[0]?.stops).toBe(1);
});

test('unexpected process exit does not cause a restart loop', async () => {
  const f = fixture();

  f.children[0]?.exit(0);
  expect(await f.supervisor.exited).toBe(0);
  expect(f.children).toHaveLength(1);
});

test('launch failure is terminal', async () => {
  const supervisor = superviseDevelopment(
    {
      launch: () => {
        throw new Error('fixture');
      },
      log: () => {},
    },
    false,
  );

  expect(await supervisor.exited).toBe(1);
});

test('failed drain request cannot start a replacement, even after a later clean exit', async () => {
  const exit = Promise.withResolvers<number>();
  let launches = 0;

  const supervisor = superviseDevelopment(
    {
      launch: () => {
        launches++;

        return {
          exited: exit.promise,
          stop: () => {
            throw new Error('fixture IPC failure');
          },
        };
      },
      log: () => {},
    },
    false,
  );

  supervisor.restart();
  exit.resolve(0);
  expect(await supervisor.exited).toBe(1);
  expect(launches).toBe(1);
});
