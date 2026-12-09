import { expect, test } from 'bun:test';

import { report, STAGES, summary } from './check-stages';
import type { Result } from './check-stages';

const [types, , , lint] = STAGES;

const result = (stage: Result['stage'], passed: boolean, output = ''): Result => ({
  stage,
  passed,
  output,
  seconds: 1.25,
});

test('a passing stage is one line with what it skipped or its score, and nothing else', () => {
  const passed = report(
    result(types, true, 'No type errors\ndesktop:typecheck skipped: no SDK.\nNo type errors'),
    false,
  );

  expect(passed.split('\n')).toEqual([
    expect.stringMatching(/^✓ +types +desktop:typecheck skipped: no SDK +1\.3s$/),
  ]);
  expect(report(result(lint, true, '✓ No problems in 3918 files'), false)).toMatch(
    /^✓ +lint +1\.3s$/,
  );
});

test('a failed stage prints its output under its line, then how to run it alone', () => {
  const lines = report(
    result(lint, false, 'src/a.ts:3:7 no-unused-vars\n\n1 problem'),
    false,
  ).split('\n');

  expect(lines[0]).toMatch(/^✗ +lint /);
  expect(lines.slice(1)).toEqual([
    '  src/a.ts:3:7 no-unused-vars',
    '',
    '  1 problem',
    '  Run it again: bun run lint',
  ]);
});

test('colour only when asked', () => {
  expect(report(result(lint, true), false)).not.toContain('\u001B');
  expect(report(result(lint, true), true)).toContain('\u001B[32m');
});

test('the summary names every failed stage', () => {
  expect(summary([result(types, true), result(lint, true)], 20.04)).toBe(
    'All 2 checks passed in 20.0s.',
  );
  expect(summary([result(types, false), result(lint, false)], 31)).toBe(
    '2 of 2 checks failed in 31.0s: types, lint.',
  );
});
