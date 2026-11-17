import { expect, it } from 'bun:test';

import type { LinkedTodoRequest } from '@visor/shared/linked-todos';
import type { Todo } from '@visor/shared/todo-list';

import { createLooks, type TodoPeers } from './peer-start';

const A = 'https://a.example.test';
const B = 'https://b.example.test';
const C = 'https://c.example.test';
const ID = 'todo-12345678-1234-4234-8234-123456789abc';

const todo = (asked?: string[]) =>
  ({ id: ID, title: 'Tidy', notes: '', ...(asked ? { asked } : {}) }) as Todo;

// A, linked with B and C, each answering as `answers` says; one that throws doesn't answer.
const peersOf = (answers: Record<string, (request: LinkedTodoRequest) => unknown>) => {
  const asked: { url: string; request: LinkedTodoRequest; ms?: number }[] = [];

  const peers: TodoPeers = {
    self: () => A,
    members: () => [B, C],
    other: (url) => ({ name: url === B ? 'B' : 'C' }),
    caller: () => undefined,
    ask: async (url, request, ms) => {
      asked.push({ url, request, ms });

      const answer = answers[url];

      if (!answer) throw new TypeError('Away.');

      return answer(request);
    },
    identity: async () => undefined,
  };

  return { peers, asked };
};

const idle = () => ({ progress: { [ID]: { state: 'not-started' } } });

it('a silent instance stops a press only when this one asked it to start the to-do', async () => {
  const { peers } = peersOf({ [B]: idle });
  const looks = createLooks(peers);

  expect(await looks.going(todo())).toBeUndefined();
  await expect(looks.going(todo([C]))).rejects.toThrow(
    "C doesn't answer, and it may still be working on this.",
  );
  expect(await looks.progress([todo(), todo([C])])).toEqual({
    [ID]: { state: 'unknown', on: C },
  });
});

it("one instance's word that a third it asked doesn't answer stops a press here too", async () => {
  const { peers } = peersOf({
    [B]: () => ({ progress: { [ID]: { state: 'unknown', on: C } } }),
    [C]: idle,
  });

  await expect(createLooks(peers).going(todo())).rejects.toThrow("C doesn't answer");

  // Asked for another, an instance looks at those it asked alone, so no look asks onward.
  const { peers: own, asked } = peersOf({ [B]: idle });

  expect(await createLooks(own).asked([todo([B, C])])).toEqual({
    [ID]: { state: 'unknown', on: C },
  });

  const look = { action: 'look' as const, todos: [ID], alone: true as const };

  expect(asked.map(({ url, request }) => [url, request])).toEqual([
    [B, look],
    [C, look],
  ]);
});

it('looks wait briefly, go in parts past a thousand, and skip one that just failed', async () => {
  let now = 0;

  const { peers, asked } = peersOf({
    [B]: (request) => ({
      progress: Object.fromEntries(
        (request.action === 'look' ? request.todos : []).map((id) => [
          id,
          { state: 'not-started' },
        ]),
      ),
    }),
  });

  const looks = createLooks(peers, () => now);

  await looks.going(todo());
  expect(asked.map(({ ms }) => ms)).toEqual([3000, 3000]);

  asked.length = 0;

  const many = Array.from({ length: 2500 }, (_, index) => ({
    ...todo(),
    id: `todo-12345678-1234-4234-8234-${String(index).padStart(12, '0')}`,
  }));

  await looks.progress(many);
  expect(asked.filter(({ url }) => url === B).map(({ ms }) => ms)).toEqual([1500, 1500, 1500]);

  // C failed a moment ago, so the screens don't wait on it again until a while has passed.
  asked.length = 0;
  now += 6000;
  await looks.progress([todo()]);
  expect(asked.map(({ url }) => url)).toEqual([B]);
  now += 30_000;
  await looks.progress([todo([C])]);
  expect(asked.map(({ url }) => url)).toEqual([B, B, C]);
});
