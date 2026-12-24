import { expect, it } from 'bun:test';

import { cakeChatReply } from './cake-chat';

const ASKED = 'Watch the cake for chamber 09.';

const answered = (owner: string[], results: number) =>
  cakeChatReply({ owner, results, messages: [] });

const text = (reply: ReturnType<typeof answered>) => JSON.stringify(reply?.content);

it('leaves other chats alone', () => {
  expect(answered(['Draft a short changelog entry for this week.'], 0)).toBeUndefined();
});

it('asks how late the cake can be and goes on with the answer', () => {
  const question = answered([ASKED], 0);

  expect(question?.stopReason).toBe('toolUse');
  expect(text(question)).toContain('How late can the cake be?');
  expect(text(answered([ASKED, '5 minutes'], 1))).toContain('CAKE_LATE_MINUTES = 5;');
  expect(answered([ASKED, '5 minutes'], 2)?.stopReason).toBe('stop');
});
