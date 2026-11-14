import { expect, test } from 'bun:test';

import { chunks, discordMarkdown } from './format';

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

test('a long reply splits under the limit and reopens a code block it cuts through', () => {
  const code = Array.from({ length: 200 }, (_, line) => `console.log(${line});`).join('\n');
  const pieces = chunks(`Here is the script:\n\n\`\`\`ts\n${code}\n\`\`\``);

  expect(pieces.length).toBeGreaterThan(1);
  expect(pieces.every((piece) => piece.length <= 2000)).toBe(true);
  expect(pieces.every((piece) => (piece.match(/```/g) ?? []).length % 2 === 0)).toBe(true);
  expect(pieces[1]?.startsWith('```ts\n')).toBe(true);
});
