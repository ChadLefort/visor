import { describe, expect, it } from 'bun:test';

import { applyPatch, splitChanges } from './snapshot-patch';
import type { HeldValue } from './snapshot-patch';
import growFixtures from './snapshot-patch-grow.fixtures.json';
import fixtures from './snapshot-patch.fixtures.json';

type Value = Record<string, unknown> & { messages: unknown[] };

const message = (id: string, text = id) => ({ id, role: 'assistant', text });

const sendAll = (values: Value[]) => {
  let held: HeldValue | undefined;

  return values.map((value) => {
    const update = splitChanges(held, value, 'messages', value.messages);

    held = update.held;

    return update;
  });
};

const updateBetween = (first: Value, second: Value) => {
  const update = sendAll([first, second])[1];

  return { event: update?.event, data: update?.data && JSON.parse(update.data) };
};

const first: Value = {
  messages: [message('1'), message('2')],
  partial: 'Hel',
  tools: [],
  usage: { input: 1 },
};

describe('splitChanges', () => {
  it('sends the first value whole', () => {
    const [update] = sendAll([first]);

    expect(update?.event).toBeUndefined();
    expect(JSON.parse(update.data!)).toEqual({ revision: 0, value: first });
  });

  it('sends nothing when nothing changed', () => {
    expect(updateBetween(first, structuredClone(first))).toEqual({
      event: 'patch',
      data: undefined,
    });
  });

  it('sends just the new messages and where they start', () => {
    const next = { ...first, messages: [...first.messages, message('3'), message('4')] };

    expect(updateBetween(first, next)).toEqual({
      event: 'patch',
      data: { revision: 1, append: { from: 2, items: [message('3'), message('4')] } },
    });
  });

  it('sends the last message again when only it changed, with any new ones', () => {
    const next = { ...first, messages: [message('1'), message('2', 'Done'), message('3')] };

    expect(updateBetween(first, next).data).toEqual({
      revision: 1,
      append: { from: 1, items: [message('2', 'Done'), message('3')] },
    });
  });

  it('starts the first messages at the beginning', () => {
    const empty = { ...first, messages: [] };

    expect(updateBetween(empty, first).data).toEqual({
      revision: 1,
      append: { from: 0, items: first.messages },
    });
  });

  it('drops the oldest messages when the capped window slides', () => {
    const next = { ...first, messages: [message('2'), message('3')] };

    expect(updateBetween(first, next)).toEqual({
      event: 'patch',
      data: { revision: 1, drop: 1, append: { from: 1, items: [message('3')] } },
    });
  });

  it('drops only the front when the window slides past messages that left together', () => {
    const before = { ...first, messages: [message('1'), message('2'), message('3')] };
    const next = { ...first, messages: [message('3'), message('4', 'Done')] };

    expect(updateBetween(before, next).data).toEqual({
      revision: 1,
      drop: 2,
      append: { from: 1, items: [message('4', 'Done')] },
    });
  });

  it('keeps revisions increasing across replacement snapshots and skips unchanged values', () => {
    const replaced = { ...first, messages: [message('1', 'Edited'), message('2')] };

    const updates = sendAll([
      first,
      { ...first, partial: 'Hello' },
      replaced,
      structuredClone(replaced),
      { ...replaced, partial: 'Hello' },
      { ...replaced, messages: [message('3'), message('4')] },
    ]);

    expect(updates.map(({ held }) => held.revision)).toEqual([0, 1, 2, 2, 3, 4]);
    expect(
      updates.filter(({ data }) => data).map(({ data }) => JSON.parse(data!).revision),
    ).toEqual([0, 1, 2, 3, 4]);
  });

  it('sends the whole value when an earlier message changes', () => {
    const next = { ...first, messages: [message('1', 'Edited'), message('2'), message('3')] };

    expect(updateBetween(first, next)).toEqual({
      event: undefined,
      data: { revision: 1, value: next },
    });
  });

  it('sends the whole value when a message goes away', () => {
    const next = { ...first, messages: [message('1')] };

    expect(updateBetween(first, next)).toEqual({
      event: undefined,
      data: { revision: 1, value: next },
    });
  });
});

describe('splitChanges for other keys', () => {
  it('sends only the other keys that were added, changed or removed', () => {
    const next = { messages: first.messages, tools: [], partial: 'Hello', todos: ['Check it'] };

    expect(updateBetween(first, next).data).toEqual({
      revision: 1,
      text: [['partial', 3, 'lo']],
      set: { todos: ['Check it'] },
      unset: ['usage'],
    });
  });

  it('treats a key set to undefined as gone, as JSON does', () => {
    expect(updateBetween(first, { ...first, partial: undefined }).data).toEqual({
      revision: 1,
      unset: ['partial'],
    });

    expect(updateBetween({ ...first, partial: undefined }, first).data).toEqual({
      revision: 1,
      set: { partial: 'Hel' },
    });
  });

  it('compares nested values by their JSON', () => {
    const next = { ...first, usage: { input: 2 } };

    expect(updateBetween(first, next).data).toEqual({ revision: 1, set: { usage: { input: 2 } } });
  });

  it('sends new messages and other changes in one patch', () => {
    const next = { ...first, messages: [...first.messages, message('3')], partial: '' };

    expect(updateBetween(first, next).data).toEqual({
      revision: 1,
      append: { from: 2, items: [message('3')] },
      set: { partial: '' },
    });
  });
});

describe('applyPatch', () => {
  it('appends from the index given and replaces or removes the other keys', () => {
    const patch = {
      revision: 1,
      append: { from: 1, items: [message('2', 'Done'), message('3')] },
      set: { partial: '', todos: [] },
      unset: ['usage'],
    };

    expect(applyPatch(first, patch, 'messages')).toEqual({
      messages: [message('1'), message('2', 'Done'), message('3')],
      partial: '',
      tools: [],
      todos: [],
    });
  });

  it('keeps the messages when the patch has none', () => {
    expect(applyPatch(first, { revision: 1, set: { partial: 'Hello' } }, 'messages')).toEqual({
      ...first,
      partial: 'Hello',
    });
  });

  it("refuses a patch that doesn't fit the value", () => {
    const append = (from: unknown, items: unknown = []) => ({
      revision: 1,
      append: { from, items },
    });

    for (const patch of [
      null,
      [],
      'patch',
      append(3),
      append(-1),
      append(1.5),
      append('1'),
      append(1, 'items'),
      { revision: 1, drop: 3 },
      { revision: 1, drop: 0 },
      { revision: 1, drop: 1, append: { from: 2, items: [] } },
      { revision: 1, set: [] },
      { revision: 1, unset: 'usage' },
    ]) {
      expect(applyPatch(first, patch, 'messages')).toBeUndefined();
    }

    expect(applyPatch({ messages: 'none' }, { revision: 1 }, 'messages')).toBeUndefined();
  });

  it('refuses a patch with a missing revision', () => {
    const patch = { text: [['partial', 3, 'lo']] };

    expect(applyPatch(first, patch, 'messages')).toBeUndefined();
    expect(applyPatch(first, { revision: 1, ...patch }, 'messages')).toEqual({
      ...first,
      partial: 'Hello',
    });
  });
});

it('rebuilds exactly the value sent, whatever changes in between', () => {
  const values: Value[] = [
    first,
    { ...first, partial: 'Hello', tools: [{ id: 't', output: 'a' }] },
    { ...first, messages: [...first.messages, message('3')], partial: '' },
    { ...first, messages: [...first.messages, message('3', 'Final')], error: 'Failed' },
    { messages: [message('3', 'Final'), message('4')], partial: '' },
    { messages: [message('3', 'Final'), message('4')], partial: '', usage: undefined },
    { messages: [message('4'), message('5')], partial: '' },
    { messages: [message('5'), message('6', 'Half'), message('7')], partial: '' },
    { messages: [message('6', 'Half'), message('7', 'Done')], partial: 'Next' },
    { messages: [], todos: [{ id: '1' }] },
    { messages: [message('5')], todos: [{ id: '1' }] },
  ];

  let rebuilt: Record<string, unknown> | undefined;

  for (const [index, update] of sendAll(values).entries()) {
    if (update.event !== 'patch') rebuilt = JSON.parse(update.data).value;
    else if (update.data && rebuilt) {
      rebuilt = applyPatch(rebuilt, JSON.parse(update.data), 'messages');
    }

    expect(rebuilt).toEqual(values[index]);
  }
});

describe('splitChanges with stable items', () => {
  const values: Value[] = [
    first,
    { ...first, partial: 'Hello' },
    { ...first, messages: [...first.messages, message('3')], partial: '' },
    { ...first, messages: [...first.messages, message('3'), message('4')], error: undefined },
    { messages: [message('3'), message('4'), message('5')], partial: 'Next' },
  ];

  const sendStable = () => {
    let held: HeldValue | undefined;

    return values.map((value) => {
      const update = splitChanges(held, value, 'messages', value.messages, { stable: true });

      held = update.held;

      return update;
    });
  };

  it('sends exactly what it sends without them', () => {
    expect(sendStable().map(({ event, data }) => ({ event, data }))).toEqual(
      sendAll(values).map(({ event, data }) => ({ event, data })),
    );
  });

  it('sends the whole value exactly as JSON.stringify writes it', () => {
    const value = { partial: 'a', messages: [message('1'), undefined], gone: undefined, n: 1 };

    expect(splitChanges(undefined, value, 'messages', value.messages, { stable: true }).data).toBe(
      `{"revision":0,"value":${JSON.stringify(value)}}`,
    );
  });

  it('serializes each message once while the rest of the value streams', () => {
    let serialized = 0;

    const settled = {
      ...message('1'),
      toJSON: () => {
        serialized++;

        return message('1');
      },
    };

    let held: HeldValue | undefined;

    for (const partial of ['H', 'He', 'Hel']) {
      const value = { messages: [settled], partial };

      held = splitChanges(held, value, 'messages', value.messages, { stable: true }).held;
    }

    expect(serialized).toBe(1);
  });
});

it('preserves a streamed reply through edits, settlement and a fresh connection', () => {
  const reply = 'A reply with 🛹 and escaped "quotes".\n'.repeat(150);

  const values: Value[] = [
    { messages: [message('owner')], partial: '' },
    ...[1, 37, 950, reply.length].map((length) => ({
      messages: [message('owner')],
      partial: reply.slice(0, length),
    })),
    { messages: [message('owner')], partial: 'An edited reply' },
    { messages: [message('owner'), message('reply', reply)], partial: '' },
  ];

  let rebuilt: Record<string, unknown> = {};

  for (const [index, update] of sendAll(values).entries()) {
    rebuilt =
      update.event === 'patch'
        ? applyPatch(rebuilt, JSON.parse(update.data!), 'messages')!
        : JSON.parse(update.data).value;
    expect(rebuilt).toEqual(values[index]);
  }

  const current = values[3];
  const reconnect = splitChanges(undefined, current, 'messages', current.messages);

  expect(reconnect.event).toBeUndefined();
  expect(JSON.parse(reconnect.data!)).toEqual({ revision: 0, value: current });
});

it('sends only appended text with a UTF-16 offset and replaces a non-append edit', () => {
  const before = { messages: [], partial: 'Hello 🛹' };
  const next = { ...before, partial: before.partial + ' world' };

  expect(updateBetween(before, next).data).toEqual({
    revision: 1,
    text: [['partial', before.partial.length, ' world']],
  });
  expect(updateBetween(next, { ...next, partial: 'Edited' }).data).toEqual({
    revision: 1,
    set: { partial: 'Edited' },
  });
  expect(
    applyPatch(before, { revision: 1, text: [['partial', 2, 'gap']] }, 'messages'),
  ).toBeUndefined();
});

it('counts escaped characters as one each in a text offset', () => {
  const before = { messages: [], partial: 'Say "hi"\\\n\t\u0001é' };
  const next = { ...before, partial: `${before.partial} and "bye"\n` };

  expect(updateBetween(before, next).data).toEqual({
    revision: 1,
    text: [['partial', before.partial.length, ' and "bye"\n']],
  });
});

it('sends the text whole when a lone high surrogate gains its pair', () => {
  const before = { messages: [], partial: 'Ride \ud83d' };
  const next = { ...before, partial: 'Ride 🛹 on' };

  expect(updateBetween(before, next).data).toEqual({ revision: 1, set: { partial: next.partial } });
});

it('keeps settled messages by reference when only a text tail changes', () => {
  const next = applyPatch(first, { revision: 1, text: [['partial', 3, 'lo']] }, 'messages');

  expect(next?.messages).toBe(first.messages);
});

// The iPhone app's patcher runs the same cases, so the two can't drift apart.
describe('applyPatch fixtures', () => {
  for (const { name, base, patch, split, expected } of [...fixtures, ...growFixtures]) {
    it(name, () => {
      expect(applyPatch(base, patch, split) ?? null).toEqual(expected);
    });
  }
});

describe('growing tool output', () => {
  const WINDOW = 50_000;
  const line = (index: number) => `ok ${index} the pricing card wraps on narrow screens "🛹"\n`;

  const running = (lines: number, others: unknown[] = []): Value => {
    const output = Array.from({ length: lines }, (_, index) => line(index))
      .join('')
      .slice(-WINDOW);

    return { messages: [], partial: '', tools: [...others, { id: 'call', name: 'bash', output }] };
  };

  const follow = (values: Value[], grows: boolean) => {
    let held: HeldValue | undefined;
    let rebuilt: Record<string, unknown> | undefined;
    const patches: string[] = [];

    for (const value of values) {
      const update = splitChanges(held, value, 'messages', value.messages, { grows });

      held = update.held;

      if (!update.data) continue;

      if (update.event) {
        patches.push(update.data);
        rebuilt = applyPatch(rebuilt ?? {}, JSON.parse(update.data), 'messages');
      } else rebuilt = JSON.parse(update.data).value;

      expect(rebuilt).toEqual(value);
    }

    return patches;
  };

  it('sends only the new lines, also once the window slides', () => {
    const values = Array.from({ length: 200 }, (_, tick) => running(1 + tick * 10));
    const patches = follow(values, true);

    expect(patches).toHaveLength(199);
    expect(Math.max(...patches.map((patch) => patch.length))).toBeLessThan(1000);
    expect(patches.every((patch) => JSON.parse(patch).set === undefined)).toBe(true);
  });

  it('finds the slide in output that repeats itself', () => {
    const repeated = (last: string) => ({
      messages: [],
      tools: [{ id: 'call', output: `${'.'.repeat(1000)}${last}` }],
    });

    const next = { messages: [], tools: [{ id: 'call', output: `${'.'.repeat(900)}ab` }] };

    expect(JSON.parse(follow([repeated('a'), next], true)[0]).grow).toEqual([
      [['tools', 0, 'output'], 1001, 100, 'b'],
    ]);
  });

  it('sends the list whole when a tool starts, and always to a client that does not ask', () => {
    const second = { id: 'second', name: 'read', output: '' };

    expect(JSON.parse(follow([running(2), running(2, [second])], true)[0]).set.tools).toHaveLength(
      2,
    );
    expect(JSON.parse(follow([running(2), running(3)], false)[0])).toEqual({
      revision: 1,
      set: { tools: running(3).tools },
    });
  });

  it('sends a value whole when more than its text changed', () => {
    const value = (output: string, status: string) => ({
      messages: [],
      shells: { '7': { output, status } },
    });

    expect(JSON.parse(follow([value('a', 'running'), value('ab', 'done')], true)[0])).toEqual({
      revision: 1,
      set: { shells: { '7': { output: 'ab', status: 'done' } } },
    });
  });
});
