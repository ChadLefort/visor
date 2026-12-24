import { expect, it } from 'bun:test';

import { sideChatReply } from './side-chats';

const text = (reply: ReturnType<typeof sideChatReply>) => JSON.stringify(reply?.content);

it('leaves chats the site does not start to the rest of the script', () => {
  expect(sideChatReply('Draft a short changelog entry for this week.', 0, 1)).toBeUndefined();
});

it('makes its tool calls first, then answers, then follows up', () => {
  const first = 'Give me three takes on the chamber cards for phones.';
  const call = sideChatReply(first, 0, 1);

  expect(call?.stopReason).toBe('toolUse');
  expect(text(call)).toContain('"name":"create_artifact"');
  expect(text(sideChatReply(first, 1, 1))).toContain('My pick.');

  const change = sideChatReply(first, 1, 2);

  expect(text(change)).toContain('"name":"edit"');
  expect(text(sideChatReply(first, 2, 2))).toContain('takes the full width');
});

it("answers a comment on the board's phone layout", () => {
  const first = 'How should the chamber board look on phones?';

  expect(text(sideChatReply(first, 0, 1))).toContain('one column below 720px');
  expect(text(sideChatReply(first, 0, 2))).toContain('stays red at every width');
});

it('offers a reply for each take on the usage chart', () => {
  const first = 'Give me three takes on the test chamber usage chart for the billing page.';

  expect(text(sideChatReply(first, 1, 1))).toContain('"name":"create_artifact"');

  const answer = sideChatReply(first, 2, 1);

  expect(text(answer)).toContain('"name":"ask"');
  expect(text(answer)).toContain('Go with B');
  expect(text(sideChatReply(first, 3, 2))).toContain('Going with B.');
});

it('answers the code editor question about chamber 09', () => {
  const reply = sideChatReply('Why does chamber 09 return undefined here?', 0, 1);

  expect(text(reply)).toContain('**Under review**');
});

it('knows a hand-off by its prompt wherever the mention sits', () => {
  const reply = sideChatReply('@glados run the migration audit on staging', 0, 1);

  expect(reply?.stopReason).not.toBe('toolUse');
  expect(text(reply)).toContain('Started it on GLaDOS.');
});

it('fixes the chamber board only once it is asked to, and works for a while', () => {
  const first = 'Can you check the chamber board on phones?';

  expect(text(sideChatReply(first, 0, 1))).toContain('Want me to fix what I find');
  expect(text(sideChatReply(first, 0, 2))).toContain('"name":"read"');
  expect(text(sideChatReply(first, 1, 2))).toContain('"name":"edit"');
  expect(text(sideChatReply(first, 2, 2))).toContain('Chamber 04 now leads the board');
});
