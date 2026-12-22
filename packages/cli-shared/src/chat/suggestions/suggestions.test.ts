import { expect, test } from 'bun:test';

import type { SlashCommand } from '@visor/shared/composer/slash-commands';

import { suggestionsFor } from './suggestions';

const commands: SlashCommand[] = [
  { name: 'new', description: 'Start a new chat', run: () => {} },
  { name: 'todo', argument: '<text>', description: 'Add an item', run: () => {} },
];

const mention = (token: string) => ({ token, label: token, detail: '', icon: '', color: '' });

const mentions = [mention('@Reviewer'), mention('@Researcher')];

const offer = (text: string, cursor = text.length) =>
  suggestionsFor(text, cursor, { commands, mentions }).map(({ label }) => label);

test('offers commands only while a command is being typed', () => {
  expect(offer('/')).toEqual(['/new', '/todo']);
  expect(offer('/to')).toEqual(['/todo']);
  expect(offer('/todo buy milk')).toEqual([]);
  expect(offer('see /to')).toEqual([]);
});

test('offers who an @ could name, and puts the name where it was typed', () => {
  expect(offer('ask @rev')).toEqual(['@Reviewer']);
  expect(offer('mail me@rev')).toEqual([]);
  expect(offer('@Reviewer')).toEqual([]);

  const [picked] = suggestionsFor('ask @rev about it', 8, { commands, mentions });

  expect(picked?.pick).toEqual({ text: 'ask @Reviewer about it' });
});
