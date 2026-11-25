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

it('sends the kept conversation only when the saved session no longer matches the owner messages', async () => {
  const messages = [user('one'), assistant('reply one'), user('edited two')];

  const matching = await request(relay({ historyFingerprint: 'x' }), messages);
  const [call] = matching.content;

  // A saved session that matches the messages before this one needs no history.
  const { arguments: args } = call as { arguments: { history: { before: string }; kept?: string } };

  const unchanged = await request(relay({ historyFingerprint: args.history.before }), messages);

  expect((unchanged.content[0] as { arguments: { kept?: string } }).arguments.kept).toBeUndefined();
  expect(args.kept).toContain('Owner: one');
  expect(args.kept).toContain('Antigravity: reply one');
  expect(args.kept).not.toContain('edited two');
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
