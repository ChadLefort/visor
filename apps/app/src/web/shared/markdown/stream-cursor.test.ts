import { expect, it } from 'bun:test';

import { quickly } from '@visor/shared/time/quickly.fixture';

import { CURSOR_MARK as MARK, withCursor, withoutCursor } from './stream-cursor';

it('puts the cursor right after the last word, before the space or line break after it', () => {
  expect(withCursor('The cake is a ')).toBe(`The cake is a${MARK} `);
  expect(withCursor('The cake\n')).toBe(`The cake${MARK}\n`);
  expect(withCursor('| cake | lie |\n| --- | --- |\n| yes |')).toBe(
    `| cake | lie |\n| --- | --- |\n| yes |${MARK}`,
  );
  expect(withCursor('```ts\nconst cake = 1;\n')).toBe(`\`\`\`ts\nconst cake = 1;${MARK}\n`);
});

it('goes inside a list item, heading or quote that has only just started', () => {
  expect(withCursor('Steps:\n\n- ')).toBe(`Steps:\n\n- ${MARK}`);
  expect(withCursor('## ')).toBe(`## ${MARK}`);
  expect(withCursor('1. ')).toBe(`1. ${MARK}`);
});

it("stays off a fence or a table's divider, where it would change what the text means", () => {
  expect(withCursor('Here:\n\n```ts\n')).toBeUndefined();
  expect(withCursor('| cake | lie |\n| --- | ---')).toBeUndefined();
});

it('reads a table row that is mostly blank as fast as any other', () => {
  const row = `| - |${'  |'.repeat(15)} lie |`;

  expect(quickly(() => withCursor(row))).toBe(`${row}${MARK}`);

  expect(withCursor('| cake | lie |\n|: -- |  | :-: | ---')).toBe(
    `| cake | lie |\n|: -- |  | :-: | ---${MARK}`,
  );
  expect(withCursor('| cake | lie |\n| :-- |  | :-: | ---')).toBeUndefined();
});

it('comes out again for text that is not drawn as words', () => {
  expect(withoutCursor(`https://example.com/cake${MARK}`)).toBe('https://example.com/cake');
});
