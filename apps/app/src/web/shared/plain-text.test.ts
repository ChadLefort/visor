import { describe, expect, test } from 'bun:test';

import { plainText } from './plain-text';

describe('plainText', () => {
  test('drops code blocks and markdown markers', () => {
    const markdown = [
      '## What the ticket needs',
      '',
      'The loop comes from `src/login.ts`:',
      '```ts',
      "export const next = () => '/login';",
      '```',
      '- It is **always** hit',
      '1. See [the docs](https://example.com)',
    ].join('\n');

    expect(plainText(markdown)).toBe(
      'What the ticket needs The loop comes from src/login.ts: It is always hit See the docs',
    );
  });

  test('drops an unterminated code block', () => {
    expect(plainText('Before ```ts\nconst a = 1;')).toBe('Before');
  });
});
