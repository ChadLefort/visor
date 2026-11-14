import { expect, test } from 'bun:test';

import { quoteMarkdown } from './quote';

test('a quote marks every line, keeps blank ones inside it, and leaves room for the reply', () => {
  expect(quoteMarkdown('  Looks good.\n\nOne nit:\n- rename it  ')).toBe(
    '> Looks good.\n>\n> One nit:\n> - rename it\n\n',
  );
});
