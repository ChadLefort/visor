import { expect, it } from 'bun:test';

import type { Message, Model } from '@earendil-works/pi-ai';

import { relayRequest } from './relay';

const model = {
  api: 'antigravity-acp',
  provider: 'antigravity',
  id: 'gemini-test',
} as Model<'antigravity-acp'>;

const user = (text: string): Message => ({ role: 'user', content: text, timestamp: 0 });

const assistant = (text: string): Message =>
  ({ role: 'assistant', content: [{ type: 'text', text }] }) as unknown as Message;

const relay = (saved: { historyFingerprint: string } | undefined) =>
  relayRequest({ get: () => saved as never }, () => 'gemini-test-high');

const request = (
  send: ReturnType<typeof relay>,
  messages: Message[],
  sessionId: string | null = 'chat',
) => send(model, { messages } as never, { sessionId: sessionId ?? undefined }).result();

it('answers an owner message with a call to the turn, carrying only that message and its model', async () => {
  const message = await request(relay(undefined), [
    { role: 'system', content: 'Visor system prompt and tools' } as Message,
    user('Fix the build'),
  ]);

  expect(message.stopReason).toBe('toolUse');
  expect(message.content).toMatchObject([
    {
      type: 'toolCall',
      name: 'antigravity',
      arguments: { message: 'Fix the build', model: 'gemini-test-high' },
    },
  ]);
  expect(JSON.stringify(message)).not.toContain('Visor system prompt');
});

const called = (message: string): Message =>
  ({
    role: 'assistant',
    content: [{ type: 'toolCall', id: 'a', name: 'antigravity', arguments: { message } }],
  }) as unknown as Message;

const argumentsOf = async (send: ReturnType<typeof relay>, messages: Message[]) =>
  (
    (await request(send, messages)).content[0] as {
      arguments: { history: { before: string }; kept?: string };
    }
  ).arguments;

it('sends the kept conversation only when the saved session no longer matches what it was sent', async () => {
  const messages = [user('one'), called('one'), assistant('reply one'), user('edited two')];
  const { history } = await argumentsOf(relay(undefined), messages);

  const same = await argumentsOf(relay({ historyFingerprint: history.before }), messages);
  const edited = await argumentsOf(relay({ historyFingerprint: 'other' }), messages);

  expect(same.kept).toBeUndefined();
  expect(edited.kept).toContain('Owner: one');
  expect(edited.kept).toContain('Antigravity: reply one');
  expect(edited.kept).not.toContain('edited two');
});

it("counts only what the turn was sent, not Visor's own context or what another model answered", async () => {
  const plain = await argumentsOf(relay(undefined), [
    user('one'),
    called('one'),
    assistant('reply'),
    user('two'),
  ]);

  const withContext = await argumentsOf(relay(undefined), [
    user('earlier chat with another model'),
    assistant('answered by another model'),
    user('one'),
    called('one'),
    assistant('reply'),
    user('Visor shell context'),
    user('two'),
  ]);

  expect(withContext.history.before).toBe(plain.history.before);
});

it('sends what the owner wrote, without the notes Visor adds to a message', async () => {
  const message = await request(relay(undefined), [
    user(
      'Fix it\n\nVisor did this as the message was sent:\n- [switch] Switched this conversation to antigravity/gemini, so this message gets its answer from that model.',
    ),
  ]);

  expect((message.content[0] as { arguments: { message: string } }).arguments.message).toBe(
    'Fix it',
  );
});

it("turns the turn's result into the reply, and an error into a failed one", async () => {
  const result = (text: string, isError: boolean): Message =>
    ({
      role: 'toolResult',
      toolName: 'antigravity',
      toolCallId: 'a',
      content: [{ type: 'text', text }],
      isError,
      timestamp: 0,
    }) as Message;

  const answered = await request(relay(undefined), [user('hi'), result('Done.', false)]);

  expect(answered.content).toEqual([{ type: 'text', text: 'Done.' }]);

  const failed = await request(relay(undefined), [user('hi'), result('No folder.', true)]);

  expect(failed).toMatchObject({ stopReason: 'error', errorMessage: 'No folder.' });
});

it('refuses a request that is not an owner message in a chat', async () => {
  expect(await request(relay(undefined), [user('hi')], null)).toMatchObject({
    stopReason: 'error',
  });
  expect(await request(relay(undefined), [user('hi'), assistant('hello')])).toMatchObject({
    stopReason: 'error',
  });
});
