import { expect, it } from 'bun:test';

import type { LinkedTodoRequest } from '@visor/shared/linked-todos';
import { preferredWork as preferred, type Todo } from '@visor/shared/todo-list';
import { eventually } from '@visor/testing/eventually.fixture';

import { createForwards, createLooks, startThere, type TodoPeers } from './peer-start';

const A = 'https://a.example.test';
const B = 'https://b.example.test';
const C = 'https://c.example.test';
const ID = 'todo-12345678-1234-4234-8234-123456789abc';

const todo = (asked?: string[]) =>
  ({ id: ID, title: 'Tidy', notes: '', ...(asked ? { asked } : {}) }) as Todo;

// A, linked with B and C, each answering as `answers` says; one that throws doesn't answer.
const peersOf = (
  answers: Record<string, (request: LinkedTodoRequest) => unknown>,
  members = [B, C],
) => {
  const asked: { url: string; request: LinkedTodoRequest; ms?: number }[] = [];

  const peers: TodoPeers = {
    self: () => A,
    members: () => members,
    other: (url) => ({ name: url === B ? 'B' : 'C' }),
    caller: () => undefined,
    ask: async (url, request, ms) => {
      asked.push({ url, request, ms });

      const answer = answers[url];

      if (!answer) throw new TypeError('Away.');

      return answer(request);
    },
    identity: async () => undefined,
    record: async () => undefined,
    catchUp: async () => {},
  };

  return { peers, asked };
};

const idle = () => ({ progress: { [ID]: { state: 'not-started' } } });

it('a silent instance stops a press only when this one asked it to start the todo', async () => {
  const { peers } = peersOf({ [B]: idle });
  const looks = createLooks(peers, createForwards());

  expect(await looks.going(todo())).toEqual({ silent: [C], settled: {} });
  await expect(looks.going(todo([C]))).rejects.toThrow(
    "C doesn't answer, and it may still be working on this.",
  );
  expect((await looks.progress([todo(), todo([C])])).work).toEqual({
    [ID]: { state: 'unknown', on: C },
  });
});

it("one instance's word that a third it asked doesn't answer stops a press here too", async () => {
  const { peers } = peersOf({
    [B]: () => ({ progress: { [ID]: { state: 'unknown', on: C } } }),
    [C]: idle,
  });

  await expect(createLooks(peers, createForwards()).going(todo())).rejects.toThrow(
    "C doesn't answer",
  );

  // Asked for another, an instance looks at those it asked alone, so no look asks onward.
  const { peers: own, asked } = peersOf({ [B]: idle });

  expect(await createLooks(own, createForwards()).asked([todo([B, C])])).toEqual({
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

  const looks = createLooks(peers, createForwards(), () => now);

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

it('a note toward an instance no longer linked stops nothing', async () => {
  const { peers, asked } = peersOf({ [B]: idle }, [B]);
  const looks = createLooks(peers, createForwards());

  expect(await looks.going(todo([C]))).toEqual({ silent: [], settled: {} });
  expect((await looks.progress([todo([C])])).work).toEqual({ [ID]: { state: 'not-started' } });
  expect(asked.map(({ url }) => url)).toEqual([B, B]);
});

it("a run on a third instance passes on as that instance's, never as not started", async () => {
  const going = { state: 'in-progress', key: 'chat-1', on: C } as const;
  const { peers } = peersOf({ [B]: () => ({ progress: { [ID]: going } }), [C]: idle });

  expect((await createLooks(peers, createForwards()).going(todo())).work).toEqual(going);
  // What an instance answers a look with: a third instance's word wins over none here.
  expect(preferred({ state: 'not-started' }, going)).toEqual(going);
  expect(preferred({ state: 'finished', key: 'chat-2' }, going)).toEqual(going);
  expect(preferred({ state: 'finished', key: 'chat-2' }, { state: 'not-started' })).toEqual({
    state: 'finished',
    key: 'chat-2',
  });
});

// A todo's note here, and B's answers to forwarded presses, each held until the test says.
const forwarding = () => {
  const notes = new Set<string>();
  const replies: ((answer: unknown) => void)[] = [];

  const { peers } = peersOf({
    [B]: () => new Promise((resolve) => replies.push(resolve)),
  });

  const note = async (on: boolean) => {
    const had = notes.has(B);

    if (on) notes.add(B);
    else notes.delete(B);

    return had !== on;
  };

  const forward = { peers, silent: [], forwards: createForwards(), note };
  const press = () => startThere(forward, { ...todo(), updatedAt: '2026-11-17T09:00:00.000Z' }, B);

  return { notes, replies, press, forward };
};

it('a refusal keeps the note when another press to the same instance relies on it', async () => {
  const { notes, replies, press } = forwarding();
  const first = press();
  const second = press();

  await eventually(() => replies.length === 2, { message: 'Both presses should reach B.' });

  // B takes the second, then turns down the first, which made the note.
  replies[1]?.({ key: 'chat-12345678-1234-4234-8234-123456789abc' });
  await second;
  replies[0]?.({ refused: 'It has another version of this todo.' });
  await expect(first).rejects.toThrow('B: It has another version of this todo.');
  expect(notes).toEqual(new Set([B]));

  // A press alone that B turns down takes back the note it made.
  notes.clear();

  const alone = press();

  await eventually(() => replies.length === 3, { message: 'The press should reach B.' });
  replies[2]?.({ refused: "It hasn't got this todo." });
  await expect(alone).rejects.toThrow("B: It hasn't got this todo.");
  expect(notes).toEqual(new Set());
});

it('a press toward an instance that just did not answer is refused and notes nothing', async () => {
  const { notes, replies, forward } = forwarding();

  await expect(startThere({ ...forward, silent: [B] }, todo(), B)).rejects.toThrow(
    "B doesn't answer. Try again once it's back.",
  );
  expect(notes).toEqual(new Set());
  expect(replies).toEqual([]);
});
