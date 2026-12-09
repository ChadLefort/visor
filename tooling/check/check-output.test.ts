import { expect, test } from 'bun:test';

import { readable } from './check-output';

test("drops Bun's echoed commands, Fallow's skipped entry points and colour, and keeps the errors", () => {
  const output = [
    '$ bun run typecheck && bun run site:typecheck',
    '\u001B[2m   0.47s\u001B[0m \u001B[33m WARN\u001B[0m Skipped 12 package.json entry points outside project root or containing parent directory traversal: ../.. (12x)',
    '\u001B[31merror\u001B[0m: src/a.ts:3:7 Type number is not assignable to type string   ',
    '',
    '',
    '',
    '\u001B[33m WARN\u001B[0m Graph cache decoded but not reused',
    'error: script "typecheck" exited with code 1',
    '$ total: 4',
  ].join('\n');

  expect(readable(output)).toBe(
    [
      'error: src/a.ts:3:7 Type number is not assignable to type string',
      '',
      ' WARN Graph cache decoded but not reused',
    ].join('\n'),
  );
});
