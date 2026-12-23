import { expect, test } from 'bun:test';

import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import type { Message } from '@visor/shared/chats/transcript';

import { reportOf } from './report-text';

const asked = (id: string): Message => ({ id, role: 'user', text: 'Why?' });
const says = (id: string, text: string): Message => ({ id, role: 'assistant', text });

test('answers that don’t all fit are each shortened, and a short one stays whole', () => {
  const messages = [
    asked('1'),
    says('2', 'a'.repeat(MAX_MESSAGE_LENGTH)),
    asked('3'),
    says('4', 'Short.'),
    asked('5'),
    says('6', 'c'.repeat(MAX_MESSAGE_LENGTH)),
  ];

  const report = reportOf({ status: 'waiting', messages, asks: ['1', '3', '5'] });
  const [first = '', second, third = ''] = report.split('\n\n---\n\n');

  expect(report.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
  expect(report.length).toBeGreaterThan(MAX_MESSAGE_LENGTH - 3);
  expect(second).toBe('Short.');
  expect(first).toMatch(/^a+…$/);
  expect(third).toMatch(/^c+…$/);
  expect(first.length).toBe(third.length);
});

test('only the last words before each next message count, without what was reported', () => {
  const messages = [
    asked('1'),
    says('2', 'Reported.'),
    asked('3'),
    says('4', 'Let me look.'),
    { id: '5', role: 'tool' as const, text: '' },
    says('6', 'Found it.'),
    asked('7'),
    says('8', 'Fixed it.'),
  ];

  const turn = { status: 'waiting' as const, messages, asks: ['3', '7'] };

  expect(reportOf(turn, '2')).toBe('Found it.\n\n---\n\nFixed it.');
  expect(reportOf(turn, '6')).toBe('Fixed it.');
  expect(reportOf(turn)).toBe('Reported.\n\n---\n\nFound it.\n\n---\n\nFixed it.');
});
