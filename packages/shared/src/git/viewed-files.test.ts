import { expect, test } from 'bun:test';

import { isTestFile, viewedFileFingerprint } from './viewed-files';
import fixtures from './viewed-files.fixtures.json';

test('test files match the shared fixture', () => {
  for (const item of fixtures.testFiles) {
    expect(isTestFile(item.path)).toBe(item.expected);
  }
});

test('viewed file fingerprints match the shared fixture', () => {
  for (const item of fixtures.fingerprints) {
    expect(viewedFileFingerprint(item)).toBe(item.expected);
  }
});
