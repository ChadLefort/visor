import { expect, test } from 'bun:test';

import { newChatPlaceholder, PLACEHOLDERS, replyPlaceholder } from './placeholders';
import cases from './placeholders.fixtures.json';

test.each(cases.newChat)(
  'a new chat at $hour:00 in $project, roll $roll, asks "$text"',
  ({ text, ...input }) => {
    expect(newChatPlaceholder(input)).toBe(text);
  },
);

test.each(cases.reply)('a reply with roll $roll asks "$text"', ({ roll, text }) => {
  expect(replyPlaceholder(roll)).toBe(text);
});

test('a project name is put in as it is written', () => {
  expect(newChatPlaceholder({ hour: 14, project: '$& lab', roll: 0 })).toContain('$& lab');
});

test('every project line names the project once', () => {
  const { everyday, mascot } = PLACEHOLDERS.newProjectChat;

  for (const line of [...everyday, ...mascot]) expect(line.split('{project}')).toHaveLength(2);
});
