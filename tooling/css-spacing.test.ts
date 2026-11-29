import { expect, it } from 'bun:test';

import { addRuleSpacing } from './css-spacing';

it('puts a blank line between rules, inside at-rules too', () => {
  const before = [
    '.a {',
    '  color: red;',
    '}',
    '.b {',
    '  color: blue;',
    '}',
    '/* The banner sits over the sheet. */',
    '@media (width < 600px) {',
    '  .c {',
    '    color: red;',
    '  }',
    '  .d {',
    '    color: red;',
    '  }',
    '}',
    '',
  ].join('\n');

  expect(addRuleSpacing(before)).toBe(
    [
      '.a {',
      '  color: red;',
      '}',
      '',
      '.b {',
      '  color: blue;',
      '}',
      '',
      '/* The banner sits over the sheet. */',
      '@media (width < 600px) {',
      '  .c {',
      '    color: red;',
      '  }',
      '',
      '  .d {',
      '    color: red;',
      '  }',
      '}',
      '',
    ].join('\n'),
  );
});

it('leaves braces in strings and comments, and spaced rules, alone', () => {
  const css = [
    '.a::after {',
    "  content: '}';",
    '}',
    '',
    '/* }',
    '.not-a-rule */',
    '.b {',
    '  color: red;',
    '}',
    '',
  ].join('\n');

  expect(addRuleSpacing(css)).toBe(css);
});
