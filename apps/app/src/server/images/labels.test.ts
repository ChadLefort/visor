import { expect, test } from 'bun:test';

import type { Message } from '@earendil-works/pi-ai';

import { mendImageMessages } from './labels';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString(
  'base64',
);

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).toString('base64');

const user = (mimeType: string, data: string): Message => ({
  role: 'user',
  content: [
    { type: 'text', text: 'Look at this' },
    { type: 'image', mimeType, data },
  ],
  timestamp: 1,
});

test('an image labelled as WebP that holds a PNG is sent as a PNG', () => {
  const messages = [user('image/webp', PNG), user('image/jpeg', JPEG)];
  const next = mendImageMessages(messages);

  expect(next[0]).toEqual(user('image/png', PNG));
  expect(next[1]).toBe(messages[1]);
});

test('tool results are mended too', () => {
  const result: Message = {
    role: 'toolResult',
    toolCallId: 'call',
    toolName: 'screenshot',
    content: [{ type: 'image', mimeType: 'image/jpeg', data: PNG }],
    isError: false,
    timestamp: 1,
  };

  const [next] = mendImageMessages([result]);

  expect(next).toMatchObject({ content: [{ type: 'image', mimeType: 'image/png' }] });
});

test('history whose labels already match comes back untouched', () => {
  const messages: Message[] = [
    user('image/png', PNG),
    { role: 'user', content: 'Hello', timestamp: 2 },
    user('image/png', Buffer.from('not a picture').toString('base64')),
  ];

  expect(mendImageMessages(messages)).toBe(messages);
});

test('a picture sent without words loses its empty text block', () => {
  const pictureOnly: Message = {
    role: 'user',
    content: [
      { type: 'text', text: '' },
      { type: 'image', mimeType: 'image/png', data: PNG },
    ],
    timestamp: 3,
  };

  const [next] = mendImageMessages([pictureOnly]);

  expect(next).toEqual({
    ...pictureOnly,
    content: [{ type: 'image', mimeType: 'image/png', data: PNG }],
  });
});
