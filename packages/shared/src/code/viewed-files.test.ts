import { expect, test } from 'bun:test';

import { fileFingerprint, keptViewed, withViewed } from './viewed-files';

test('a viewed mark follows the change, not just the file name', () => {
  const file = (additions: string[], ids?: [string, string]) => ({
    name: 'src/a.ts',
    additionLines: additions,
    deletionLines: [],
    ...(ids ? { prevObjectId: ids[0], newObjectId: ids[1] } : {}),
  });

  expect(fileFingerprint(file(['a']))).toBe(fileFingerprint(file(['a'])));
  expect(fileFingerprint(file(['a']))).not.toBe(fileFingerprint(file(['b'])));
  expect(fileFingerprint(file(['a'], ['111', '222']))).toBe('src/a.ts:111..222');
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
