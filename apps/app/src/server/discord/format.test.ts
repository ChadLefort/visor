import { expect, test } from 'bun:test';

import { chunks, discordMarkdown, replyImages } from './format';

test('tables become bullet groups and deep headings turn bold, but code stays as written', () => {
  const text = [
    '#### Status',
    '',
    '| Service | State | Uptime |',
    '| --- | --- | --- |',
    '| web | up | 3d |',
    '| db | down | 0m |',
    '',
    '---',
    '```',
    '| a | b |',
    '| --- | --- |',
    '```',
  ].join('\n');

  expect(discordMarkdown(text)).toBe(
    [
      '**Status**',
      '',
      '**web**',
      '• State: up',
      '• Uptime: 3d',
      '',
      '**db**',
      '• State: down',
      '• Uptime: 0m',
      '',
      '```',
      '| a | b |',
      '| --- | --- |',
      '```',
    ].join('\n'),
  );
});

test('a tilde line inside a backtick block stays code, and Discord syntax stays as written', () => {
  const text = [
    'Hi __you__, see https://example.com <@1>',
    '',
    '```',
    '~~~',
    '| a | b |',
    '| --- | --- |',
    '```',
    '',
    '| x | y |',
    '| --- | --- |',
    '| 1 | 2 |',
  ].join('\n');

  expect(discordMarkdown(text)).toBe(
    [
      'Hi __you__, see https://example.com <@1>',
      '',
      '```',
      '~~~',
      '| a | b |',
      '| --- | --- |',
      '```',
      '',
      '**1**',
      '• y: 2',
    ].join('\n'),
  );
});

test('local pictures go along as files, but not ones written inside code', () => {
  const text =
    'Run `![x](/tmp/code.png)`, see ![shot](/tmp/shot%20one.png) and ![web](https://example.com/c.png)';

  expect(discordMarkdown(text)).toBe(
    'Run `![x](/tmp/code.png)`, see  and [web](https://example.com/c.png)',
  );
  expect(replyImages([{ id: 'reply', role: 'assistant', text }])).toEqual(['/tmp/shot one.png']);
});

test('a long reply splits under the limit and reopens a code block it cuts through', () => {
  const code = Array.from({ length: 200 }, (_, line) => `console.log(${line});`).join('\n');
  const pieces = chunks(`Here is the script:\n\n\`\`\`ts\n${code}\n\`\`\``);

  expect(pieces.length).toBeGreaterThan(1);
  expect(pieces.every((piece) => piece.length <= 2000)).toBe(true);
  expect(pieces.every((piece) => (piece.match(/```/g) ?? []).length % 2 === 0)).toBe(true);
  expect(pieces[1]?.startsWith('```ts\n')).toBe(true);
});

test('a split reopens a tilde block with its own fence, past a backtick line inside it', () => {
  const code = Array.from({ length: 200 }, (_, line) => `console.log(${line});`).join('\n');
  const pieces = chunks(`Here is the script:\n\n~~~~ts\n${code}\n\`\`\`\n~~~~`);

  expect(pieces.length).toBeGreaterThan(1);
  expect(pieces[0]?.endsWith('\n~~~~')).toBe(true);
  expect(pieces[1]?.startsWith('~~~~ts\n')).toBe(true);
});
