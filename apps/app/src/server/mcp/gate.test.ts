import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Harness, TaskId } from '@earendil-works/pi-durable';

import { createMcpGate, type RunningTurn } from './gate';
import type { McpIdentity } from './tokens';

const CHAT = 7 as ConversationId;
const identity: McpIdentity = { kind: 'chat', conversationId: CHAT, tier: 'automation' };

type Call = { name: string; key: string; settle: (text: string) => void };

// An Antigravity turn whose nested calls the test settles, and a harness that records what it stopped.
const open = (timeoutMs?: number) => {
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
    ...(timeoutMs ? { timeoutMs } : {}),
  });

  const run = (name: string, sequential: boolean, signal = new AbortController().signal) =>
    gate.run(identity, CHAT, { name, sequential }, {}, signal);

  return { calls, stopped, run, end: () => (running = undefined) };
};

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

it("runs a chat's sequential tools one at a time, and its others at once", async () => {
  const { calls, run } = open();
  const first = run('screen_click', true);
  const second = run('screen_type', true);
  const search = run('web_search', false);

  await settled();

  const started = () => calls.map(({ name }) => name).toSorted();

  const settle = (name: string, text: string) =>
    calls.find((call) => call.name === name)?.settle(text);

  // The second click waits its turn; the search does not.
  expect(started()).toEqual(['screen_click', 'web_search']);

  settle('screen_click', 'clicked');

  expect(await first).toEqual({ content: [{ type: 'text', text: 'clicked' }], isError: false });

  await settled();

  expect(started()).toEqual(['screen_click', 'screen_type', 'web_search']);

  settle('screen_type', 'typed');
  settle('web_search', 'found');

  expect(await second).toMatchObject({ content: [{ text: 'typed' }] });
  expect(await search).toMatchObject({ content: [{ text: 'found' }] });
});

it('stops a call that hangs, and one whose client went away, and says so', async () => {
  const { calls, stopped, run } = open(5);

  expect(await run('web_fetch', false)).toEqual({
    content: [{ type: 'text', text: 'web_fetch took too long and was stopped.' }],
    isError: true,
  });
  expect(stopped).toEqual([100]);

  const gone = new AbortController();
  const waiting = open();
  const call = waiting.run('web_fetch', false, gone.signal);

  await settled();
  gone.abort();

  expect(await call).toMatchObject({ isError: true });
  expect(waiting.stopped).toEqual([100]);
  expect(calls).toHaveLength(1);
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
