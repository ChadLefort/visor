import { expect, it } from 'bun:test';

import type { Message, Model } from '@earendil-works/pi-ai';

import { keptConversation, relayRequest } from './relay';

const model = {
  api: 'antigravity-acp',
  provider: 'antigravity',
  id: 'gemini-test',
} as Model<'antigravity-acp'>;

const user = (text: string): Message => ({ role: 'user', content: text, timestamp: 0 });

const assistant = (text: string): Message =>
  ({ role: 'assistant', content: [{ type: 'text', text }] }) as unknown as Message;

const relay = relayRequest(() => 'gemini-test-high');

const request = (messages: Message[], sessionId: string | null = 'chat') =>
  relay(model, { messages } as never, { sessionId: sessionId ?? undefined }).result();

const result = (id: string, text: string, isError = false, details?: unknown): Message =>
  ({
    role: 'toolResult',
    toolName: 'antigravity',
    toolCallId: id,
    content: [{ type: 'text', text }],
    isError,
    details,
    timestamp: 0,
  }) as Message;

// An owner message the turn was asked to answer: its call, its result and the reply that follows.
const turn = (id: string, message: string, reply: string, sent = true): Message[] => [
  user(message),
  {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name: 'antigravity', arguments: { message } }],
  } as unknown as Message,
  result(id, reply, false, { steps: [], ...(sent ? { sent: true } : {}) }),
  assistant(reply),
];

const argumentsOf = async (messages: Message[]) =>
  (
    (await request(messages)).content[0] as {
      arguments: { message: string; history: { before: string; after: string } };
    }
  ).arguments;

it('answers an owner message with a call to the turn, carrying only that message and its model', async () => {
  const message = await request([
    { role: 'system', content: 'Visor system prompt and tools' } as Message,
    user('Fix the build'),
  ]);

  expect(message.stopReason).toBe('toolUse');
  expect(message.content).toEqual([
    {
      type: 'toolCall',
      id: expect.any(String),
      name: 'antigravity',
      arguments: {
        message: 'Fix the build',
        model: 'gemini-test-high',
        history: { before: expect.any(String), after: expect.any(String) },
      },
    },
  ]);
});

it("counts only what Antigravity was sent, not Visor's context, another model's turns or a call stopped before its prompt", async () => {
  const plain = await argumentsOf([...turn('a', 'one', 'reply'), user('two')]);

  const crowded = await argumentsOf([
    user('earlier chat with another model'),
    assistant('answered by another model'),
    ...turn('a', 'one', 'reply'),
    user('Visor shell context'),
    ...turn('b', 'stopped while it started', 'nothing', false),
    user('two'),
  ]);

  expect(crowded.history.before).toBe(plain.history.before);
  expect(plain.history.before).not.toBe((await argumentsOf([user('one')])).history.before);
});

it('keeps only the turns Antigravity answered, with the owner messages that led to them', () => {
  const kept = keptConversation([
    user('hello'),
    assistant('Claude answered this'),
    ...turn('a', 'one', 'reply one'),
    ...turn('b', 'stopped', 'x', false),
    user('Visor shell context'),
  ]);

  expect(kept).toBe('Owner: one\n\nAntigravity: reply one');
});

it('sends what the owner wrote, without the notes Visor adds to a message', async () => {
  const { message } = await argumentsOf([
    user(
      'Fix it\n\nVisor did this as the message was sent:\n- [switch] Switched this conversation to antigravity/gemini, so this message gets its answer from that model.',
    ),
  ]);

  expect(message).toBe('Fix it');
});

it("turns the turn's result into the reply, and an error into a failed one", async () => {
  const answered = await request([user('hi'), result('a', 'Done.')]);

  expect(answered.content).toEqual([{ type: 'text', text: 'Done.' }]);

  const failed = await request([user('hi'), result('a', 'No folder.', true)]);

  expect(failed).toMatchObject({ stopReason: 'error', errorMessage: 'No folder.' });
});

it('refuses a request that is not an owner message in a chat', async () => {
  expect(await request([user('hi')], null)).toMatchObject({ stopReason: 'error' });
  expect(await request([user('hi'), assistant('hello')])).toMatchObject({ stopReason: 'error' });
});
