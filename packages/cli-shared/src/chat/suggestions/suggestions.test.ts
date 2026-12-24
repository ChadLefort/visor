import { expect, test } from 'bun:test';

import { cliColors } from '@visor/cli-shared/theme/colors';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { mentionQuery } from '@visor/shared/composer/mention-query';
import type { MentionSources } from '@visor/shared/composer/mentions';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';

import { commandSuggestions, mentionSuggestions } from './suggestions';

const commands: SlashCommand[] = [
  { name: 'new', description: 'Start a new chat', run: () => {} },
  { name: 'todo', argument: '<text>', description: 'Add an item', run: () => {} },
  { name: 'skill:unslop', description: 'Edit text', searchOnly: true, run: () => {} },
];

const sources: MentionSources = {
  instances: [{ name: 'Tower', url: 'https://tower.example.test' }],
  models: [
    {
      provider: 'anthropic',
      id: 'claude-opus-5-6',
      name: 'Claude Opus 5.6',
      contextWindow: 1_000_000,
      thinkingLevels: ['low', 'high'],
    },
  ],
  definitions: [{ name: 'Reviewer', description: 'Reads a diff\nclosely', source: 'global' }],
  councils: [{ name: 'broken', problem: 'Its file does not parse' }],
};

const offer = (text: string, files: string[] = []) => {
  const mention = mentionQuery(text, text.length);

  if (!mention) return [];

  const hex = cliColors(BUILT_IN_THEMES[0]);

  return mentionSuggestions({ text, mention, sources, files, hex });
};

const names = (text: string, files?: string[]) =>
  offer(text, files).map(({ group, label }) => `${group}: ${label}`);

test('offers commands only while one is typed, and skills once they are searched for', () => {
  const typed = (text: string) => commandSuggestions(commands, text).map(({ label }) => label);

  expect(typed('/')).toEqual(['/new', '/todo']);
  expect(typed('/uns')).toEqual(['/skill:unslop']);
  expect(typed('/todo buy milk')).toEqual([]);
  expect(typed('see /to')).toEqual([]);
});

test('groups what an @ could name, files last, and leaves out what cannot run', () => {
  expect(names('ask @', ['src/app.ts'])).toEqual([
    'Instances: Tower',
    'Start a subagent: Reviewer',
    'General helper: New subagent',
    'Models: Claude Opus 5.6',
    'Files: src/app.ts',
  ]);
  expect(names('mail me@tow')).toEqual([]);
});

test('a name typed out in full needs no menu, but a model still asks how hard to think', () => {
  expect(names('@tower')).toEqual([]);
  expect(names('@src/app.ts', ['src/app.ts'])).toEqual([]);
  expect(names('@anthropic/claude-opus-5-6')).toEqual([
    'Claude Opus 5.6 thinking: Claude Opus 5.6',
    'Claude Opus 5.6 thinking: Claude Opus 5.6 low',
    'Claude Opus 5.6 thinking: Claude Opus 5.6 high',
  ]);
});
