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

test('keeps code blocks and masks what looks like a secret, in them too', () => {
  const view = frameChatView(chat, [
    {
      id: 'm1',
      role: 'assistant',
      text: 'Here it is:\n```env\nHA_TOKEN=abc123\nPORT=8123\n```\nAnd the key is api_key=sk-live-1234567890abcdefghij for now.',
    },
  ]);

  expect(view.messages[0]?.text).toBe(
    'Here it is:\n```env\nHA_TOKEN=[REDACTED]\nPORT=8123\n```\nAnd the key is api_key=[REDACTED] for now.',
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

const GLADOS = 'https://glados.example.test';
const WHEATLEY = 'https://wheatley.example.test';

// A report as the conversation's snapshot gives it: the line for the model already gone, and the
// app's link to the chat on that instance under it.
const report = (id: string, instance: string, agent: string, text: string): Message => ({
  id,
  role: 'user',
  text: `${text}\n\n[Open it on ${agent}](${instance}/chat/chat-${id})`,
  source: 'agent',
  agent,
  instance,
});

test("shows a linked instance's report in its place, under its name and badge, without its link", () => {
  const view = frameChatView(
    chat,
    [
      { id: 'm1', role: 'user', text: '@glados @wheatley is the porch camera dark by sunset?' },
      { id: 'm2', role: 'tool', text: '', toolName: 'start_chat', toolPhase: 'call' },
      report('r1', GLADOS, 'GLaDOS', 'Yes, from about **20 minutes** after sunset.'),
      { id: 'm3', role: 'user', text: 'A subagent says hello.', source: 'agent', agent: 'Scout' },
      report('r2', WHEATLEY, 'Wheatley', 'It was stopped there.'),
      // The asking agent's own turn after the reports, with nothing to add.
      { id: 'm4', role: 'tool', text: '', toolName: 'nothing_to_add', toolPhase: 'call' },
      { id: 'm5', role: 'tool', text: '{}', toolName: 'nothing_to_add', toolPhase: 'result' },
      { id: 'm6', role: 'assistant', text: 'Then sunset it is.' },
    ],
    [
      { url: GLADOS, name: 'GLaDOS', color: '#1e4d8c', icon: 'server' },
      { url: 'https://studio.example.test', name: 'Studio', icon: 'desktop' },
    ],
  );

  expect(view.messages).toEqual([
    { id: 'm1', from: 'owner', text: '@glados @wheatley is the porch camera dark by sunset?' },
    {
      id: 'r1',
      from: 'visor',
      text: 'Yes, from about **20 minutes** after sunset.',
      instance: { name: 'GLaDOS', color: '#1e4d8c', ink: '#ffffff', icon: 'server' },
    },
    // No longer linked: its name from the report, its letter on the color the name gives.
    {
      id: 'r2',
      from: 'visor',
      text: 'It was stopped there.',
      instance: { name: 'Wheatley', color: '#c586c0', ink: '#1b1f24' },
    },
    { id: 'm6', from: 'visor', text: 'Then sunset it is.' },
  ]);
  expect(z.safeParse(FrameChatSchema, view).success).toBe(true);
});

test("draws a system's logo as the instance's letter, and keeps a link the report wrote itself", () => {
  const view = frameChatView(
    chat,
    [
      report('r1', GLADOS, 'GLaDOS', 'Done.'),
      {
        ...report('r2', GLADOS, 'GLaDOS', 'Done.'),
        text: 'See [the test chamber](https://aperture.example.test/chamber-19) first.',
      },
    ],
    [{ url: GLADOS, name: 'GLaDOS', icon: 'ubuntu' }],
  );

  expect(view.messages.map((message) => message.instance?.icon)).toEqual([undefined, undefined]);
  expect(view.messages[1]?.text).toBe(
    'See [the test chamber](https://aperture.example.test/chamber-19) first.',
  );
});

test('a frame from before reports reads one as an answer of its own', () => {
  const view = frameChatView(chat, [report('r1', GLADOS, 'GLaDOS', 'Done.')]);

  const older = z.object({
    messages: z.array(
      z.object({ id: z.string(), from: z.enum(['owner', 'visor']), text: z.string() }),
    ),
  });

  expect(z.parse(older, view).messages).toEqual([{ id: 'r1', from: 'visor', text: 'Done.' }]);
});
