import { expect, test } from 'bun:test';

import { editStats, failureLine } from './tool-summary';
import cases from './tool-summary.fixtures.json';

test.each(cases.failures)('a failure reads as its line: $name', ({ text, line }) => {
  expect(failureLine(text)).toBe(line);
});

test.each(cases.edits)('an edit counts its changed lines: $name', ({ changes, added, removed }) => {
  expect(editStats(changes)).toEqual({ added, removed });
});
