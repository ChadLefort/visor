import { expect, test } from 'bun:test';

import { voiceMessage } from '@visor/shared/speech';
import type { Message } from '@visor/shared/types';

import { voiceRoles } from './voice-roles';

const user = (id: string, text: string): Message => ({ id, role: 'user', text });
const pi = (id: string, text: string): Message => ({ id, role: 'assistant', text });
const clip = 'a'.repeat(32);

test("a voice message's last reply speaks once the turn is done; other replies offer Listen", () => {
  const messages = [
    user('1', 'Typed question'),
    pi('2', 'Typed answer'),
    user('3', voiceMessage('Is it wet out front?', clip)),
    pi('4', 'Let me look.'),
    { id: '5', role: 'tool', text: 'camera' } satisfies Message,
    pi('6', 'Dry enough to skate.'),
  ];

  expect([...voiceRoles(messages, true)]).toEqual([
    ['2', 'listen'],
    ['4', 'listen'],
    ['6', 'reply'],
  ]);
  expect(voiceRoles(messages, false).get('6')).toBe('listen');
});

test("a background subagent's report doesn't take the voice turn from the owner", () => {
  const messages = [
    user('1', voiceMessage('Check the garage.', clip)),
    pi('2', 'On it.'),
    { id: '3', role: 'user', text: 'The door is shut.', source: 'agent', agent: 'Scout' },
    pi('4', 'The garage door is shut.'),
  ] satisfies Message[];

  expect([...voiceRoles(messages, true)]).toEqual([
    ['2', 'listen'],
    ['4', 'reply'],
  ]);
});
