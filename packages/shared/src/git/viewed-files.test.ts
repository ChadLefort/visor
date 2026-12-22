import { expect, test } from 'bun:test';

import { fileFingerprint, isTestFile, keptViewed, withViewed } from './viewed-files';
import fixtures from './viewed-files.fixtures.json';

test('test files match the shared fixture', () => {
  for (const item of fixtures.testFiles) {
    expect(isTestFile(item.path)).toBe(item.expected);
  }
});

test('viewed file fingerprints match the shared fixture', () => {
  for (const item of fixtures.fingerprints) {
    expect(fileFingerprint(item)).toBe(item.expected);
  }
});

test('marking a file puts it last once, and unmarking takes it out', () => {
  expect(withViewed(['a', 'b'], 'a', true)).toEqual(['b', 'a']);
  expect(withViewed(['a', 'b'], 'a', false)).toEqual(['b']);
});

test('the marks made longest ago go once there are too many', () => {
  const many = Array.from({ length: 2000 }, (_, index) => `file-${index}`);

  expect(keptViewed(many)).toEqual(many);
  expect(keptViewed(withViewed(many, 'new', true))).toEqual([...many.slice(1), 'new']);
});
