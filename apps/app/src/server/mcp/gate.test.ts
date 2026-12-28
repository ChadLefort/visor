import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Harness, TaskId } from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';

import { createMcpGate } from './gate';
import type { RunningTurn } from './gate';
import type { McpIdentity } from './tokens';

const CHAT = 7 as ConversationId;
const identity: McpIdentity = { kind: 'chat', conversationId: CHAT, tier: 'automation' };

type Call = { name: string; key: string; settle: (text: string) => void };

const open = (limits: { timeoutMs?: number; callsPerMinute?: number } = {}) => {
  const calls: Call[] = [];
  const stopped: unknown[] = [];

  const turn = {
    context: BACKGROUND_CONTEXT,
    api: {
      conversationId: CHAT,
      callId: 'turn-call',
      executeTool: (
        name: string,
        _args: unknown,
        context: typeof BACKGROUND_CONTEXT,
        options: { key: string },
      ) =>
        new Promise((resolve, reject) => {
          calls.push({
            name,
            key: options.key,
            settle: (text) => resolve({ structuredOutput: text, isError: false, diagnostics: [] }),
          });
          context.abortSignal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    },
  } as unknown as RunningTurn;

  const harness = {
    snapshot: async () => ({
      nestedTools: calls.map(({ key }, index) => ({
        callId: `turn-call/${key}`,
        taskId: (100 + index) as TaskId,
      })),
    }),
    abortTask: async (task: TaskId) => stopped.push(task),
  } as unknown as Harness;

  let running: RunningTurn | undefined = turn;

  const gate = createMcpGate({
    harness: () => harness,
    turn: () => running,
    ...limits,
  });

  const run = (name: string, sequential: boolean, signal = new AbortController().signal) =>
    gate.run(identity, CHAT, { name, sequential }, {}, signal);

  return { calls, stopped, run, end: () => (running = undefined) };
};

it("runs a chat's sequential tools one at a time, and its others at once", async () => {
  const { calls, run } = open();
  const first = run('screen', true);
  const second = run('connected_tab', true);
  const search = run('web_search', false);

  await eventually(() => calls.length >= 2);

  const started = () => calls.map(({ name }) => name).toSorted();

  const settle = (name: string, text: string) =>
    calls.find((call) => call.name === name)?.settle(text);

  expect(started()).toEqual(['screen', 'web_search']);

  settle('screen', 'clicked');

  expect(await first).toEqual({ content: [{ type: 'text', text: 'clicked' }], isError: false });

  await eventually(() => calls.length === 3);

  expect(started()).toEqual(['connected_tab', 'screen', 'web_search']);

  settle('connected_tab', 'typed');
  settle('web_search', 'found');

  expect(await second).toMatchObject({ content: [{ text: 'typed' }] });
  expect(await search).toMatchObject({ content: [{ text: 'found' }] });
});

it('stops a call that hangs, and one whose client went away, and says so', async () => {
  const { calls, stopped, run } = open({ timeoutMs: 5 });

  expect(await run('web_fetch', false)).toEqual({
    content: [{ type: 'text', text: 'web_fetch took too long and was stopped.' }],
    isError: true,
  });
  expect(stopped).toEqual([100]);

  const gone = new AbortController();
  const waiting = open();
  const call = waiting.run('web_fetch', false, gone.signal);

  await eventually(() => waiting.calls.length === 1);
  gone.abort();

  expect(await call).toMatchObject({ isError: true });
  expect(waiting.stopped).toEqual([100]);
  expect(calls).toHaveLength(1);
});

it('never starts a call that was cancelled while it waited its turn', async () => {
  const { calls, run } = open();
  const gone = new AbortController();
  const first = run('screen', true);
  const second = run('connected_tab', true, gone.signal);

  await eventually(() => calls.length === 1);
  gone.abort();
  calls[0]?.settle('clicked');

  expect(await first).toMatchObject({ isError: false });
  expect(await second).toMatchObject({ isError: true });
  expect(calls.map(({ name }) => name)).toEqual(['screen']);
});

it("refuses a chat token's call once its Antigravity turn has ended", async () => {
  const { calls, run, end } = open();

  end();

  expect(await run('web_search', false)).toEqual({
    content: [
      { type: 'text', text: "This chat's Antigravity turn has ended, so its tools have too." },
    ],
    isError: true,
  });
  expect(calls).toEqual([]);
});

it('turns away a caller past its calls for the minute, before the tool runs', async () => {
  const { calls, run } = open({ callsPerMinute: 2 });
  const taken = [run('web_search', false), run('web_search', false)];

  expect(await run('web_search', false)).toMatchObject({
    content: [{ text: expect.stringContaining('2 calls a minute') }],
    isError: true,
  });

  await eventually(() => calls.length === 2);

  for (const call of calls) call.settle('found');

  expect(await Promise.all(taken)).toMatchObject([{ isError: false }, { isError: false }]);
  expect(calls).toHaveLength(2);
});
