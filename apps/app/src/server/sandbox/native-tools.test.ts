import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import {
  type Api,
  isRetryableAssistantError,
  type Model,
  type Models,
} from '@earendil-works/pi-ai';
import { ProviderDoc } from '@earendil-works/pi-durable';

import { refusalOf } from '@/server/models/refusal';

import { createNativeToolsGate } from './native-tools';

const antigravity = { provider: 'antigravity', id: 'gemini-3.8-flash' } as Model<Api>;
const other = { provider: 'openai', id: 'gpt-6.1-sol' } as Model<Api>;

const models = {
  streamSimple: () => 'streamed',
  completeSimple: async () => 'completed',
} as unknown as Models;

// What the stand-in models answer, which the types don't allow as a stream or a message.
const answered = (result: unknown) => result as string;

// What a hook reads of a conversation: its provider session, and its chat item, sandboxed or not.
const api = (session: string, sandboxed: boolean) =>
  ({
    conversationId: 'chat',
    snapshot: async (doc: unknown) =>
      doc === ProviderDoc ? { sessionId: session } : { item: sandboxed ? { sandboxed: true } : {} },
  }) as never;

type Handlers = Record<string, (...args: unknown[]) => Promise<unknown>>;

const request = async (
  gate: ReturnType<typeof createNativeToolsGate>,
  task: 'generation' | 'compaction',
  session: string,
  sandboxed: boolean,
) => {
  const registration = gate.extension.hooks?.find((hook) =>
    task === 'generation' ? 'beforeRequest' in hook.handlers : 'beforeCompact' in hook.handlers,
  );

  const handlers = registration?.handlers as Handlers;

  await (handlers.beforeRequest ?? handlers.beforeCompact)?.(
    {},
    api(session, sandboxed),
    BACKGROUND_CONTEXT,
  );
};

test('a conversation outside the sandbox can use a provider with tools of its own', async () => {
  const gate = createNativeToolsGate();

  await request(gate, 'generation', 'free', false);

  const guarded = gate.models(models);

  expect(answered(guarded.streamSimple(antigravity, { messages: [] }, { sessionId: 'free' }))).toBe(
    'streamed',
  );
  expect(
    answered(await guarded.completeSimple(antigravity, { messages: [] }, { sessionId: 'free' })),
  ).toBe('completed');
});

test('a sandboxed conversation, a compaction, and a session nothing has recorded are turned away', async () => {
  const gate = createNativeToolsGate();
  const guarded = gate.models(models);

  await request(gate, 'generation', 'walled', true);
  await request(gate, 'generation', 'walled-too', false);
  await request(gate, 'compaction', 'walled-too', false);

  for (const sessionId of ['walled', 'walled-too', 'unknown', undefined]) {
    const stream = guarded.streamSimple(antigravity, { messages: [] }, { sessionId });
    const message = await stream.result();

    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('outside the sandbox');
    expect(
      await guarded.completeSimple(antigravity, { messages: [] }, { sessionId }),
    ).toMatchObject({
      stopReason: 'error',
    });
  }
});

test('a conversation leaving the sandbox state it had is judged by its latest request', async () => {
  const gate = createNativeToolsGate();
  const guarded = gate.models(models);

  await request(gate, 'generation', 'chat-session', false);
  await request(gate, 'generation', 'chat-session', true);

  const message = await guarded
    .streamSimple(antigravity, { messages: [] }, { sessionId: 'chat-session' })
    .result();

  expect(message.stopReason).toBe('error');
});

test('every other provider streams as it did, sandboxed or not', async () => {
  const gate = createNativeToolsGate();

  await request(gate, 'generation', 'walled', true);

  expect(
    answered(gate.models(models).streamSimple(other, { messages: [] }, { sessionId: 'walled' })),
  ).toBe('streamed');
});

test('the refusal is neither retried nor held against the model', async () => {
  const message = await createNativeToolsGate()
    .models(models)
    .streamSimple(antigravity, { messages: [] }, { sessionId: 'unknown' })
    .result();

  expect(isRetryableAssistantError(message)).toBe(false);
  expect(refusalOf(message)).toBeUndefined();
});
