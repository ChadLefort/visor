import { expect, test } from 'bun:test';

import { chatTitle } from './chat-title';

const instances = [{ name: 'Mac Mini', url: 'https://mac-mini.example' }];

const models = [
  { provider: 'openai-codex', modelId: 'gpt-6.2-sol', thinkingLevel: 'high' as const },
];

test('the machine and the model a message is sent to first stay out of its title', () => {
  expect(
    chatTitle('@mac-mini @openai-codex/gpt-6.2-sol:high run my e2e tests', { instances, models }),
  ).toBe('run my e2e tests');
  expect(chatTitle('@Mac-Mini, run my e2e tests', { instances })).toBe('run my e2e tests');
  expect(chatTitle('@openai-codex/gpt-6.2-sol\nLook at the board', { models })).toBe(
    'Look at the board',
  );
});

test('anything else a message starts with, or names later, stays in its title', () => {
  expect(chatTitle('@types/node is out of date', { instances, models })).toBe(
    '@types/node is out of date',
  );
  expect(chatTitle('Compare it with @mac-mini', { instances })).toBe('Compare it with @mac-mini');
  expect(chatTitle('@mac-mini', { instances })).toBe('@mac-mini');
  expect(chatTitle('')).toBe('Chat');
});

test('the Markdown a message opens with stays out of its title', () => {
  expect(chatTitle('## Code review\nLook at the diff')).toBe('Code review');
  expect(chatTitle('- Fix the login')).toBe('Fix the login');
  expect(chatTitle('#1234 is broken')).toBe('#1234 is broken');
});
