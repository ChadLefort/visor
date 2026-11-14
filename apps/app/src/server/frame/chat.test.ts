import { expect, test } from 'bun:test';

import { FRAME_LIMITS, FrameChatSchema } from '@visor/shared/frame';
import type { Message } from '@visor/shared/types';
import * as z from 'zod/mini';

import { frameChatView } from './chat';
import { ticket } from './today.fixture';

const chat = ticket({ key: 'chat-1', kind: 'chat', summary: 'Porch lights' });

test('shows what the owner said and what Visor answered, nothing else', () => {
  const messages: Message[] = [
    { id: 'm1', role: 'user', text: 'Are the porch lights on?' },
    { id: 'm2', role: 'tool', text: 'cat secrets.env', toolName: 'bash', toolPhase: 'call' },
    { id: 'm3', role: 'assistant', text: 'Checking.', toolName: 'bash' },
    { id: 'm4', role: 'user', text: 'Implement the plan.', source: 'workflow' },
    { id: 'm6', role: 'assistant', text: 'The model failed.', error: true },
    { id: 'm7', role: 'assistant', text: '  ' },
    { id: 'm8', role: 'system', text: 'You are Visor.' },
    { id: 'm9', role: 'assistant', text: 'They are on.' },
  ];

  const view = frameChatView(chat, messages);

  expect(view).toEqual({
    title: 'Porch lights',
    running: true,
    messages: [
      { id: 'm1', from: 'owner', text: 'Are the porch lights on?' },
      { id: 'm9', from: 'visor', text: 'They are on.' },
    ],
  });
  expect(z.safeParse(FrameChatSchema, view).success).toBe(true);
});

test('leaves code blocks out and masks what looks like a secret', () => {
  const view = frameChatView(chat, [
    {
      id: 'm1',
      role: 'assistant',
      text: 'Here it is:\n```env\nHA_TOKEN=abc123\n```\nAnd the key is api_key=sk-live-1234567890abcdefghij for now.',
    },
  ]);

  expect(view.messages[0]?.text).toBe(
    'Here it is:\n(code left out)\nAnd the key is api_key=[REDACTED] for now.',
  );
});

test('keeps the latest messages, each clipped, within the contract', () => {
  const messages: Message[] = Array.from({ length: FRAME_LIMITS.chatMessages + 5 }, (_, index) => ({
    id: `m${index}`,
    role: 'assistant',
    text: 'x'.repeat(FRAME_LIMITS.chatText + 10),
  }));

  const view = frameChatView({ ...chat, status: 'waiting' }, messages);

  expect(view.running).toBe(false);
  expect(view.messages).toHaveLength(FRAME_LIMITS.chatMessages);
  expect(view.messages[0]?.id).toBe('m5');
  expect(view.messages[0]?.text).toHaveLength(FRAME_LIMITS.chatText);
  expect(z.safeParse(FrameChatSchema, view).success).toBe(true);
});
