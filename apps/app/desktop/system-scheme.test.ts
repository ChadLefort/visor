import { expect, test } from 'bun:test';

import { systemScheme } from './system-scheme';

test('a Mac says its scheme, and Linux or a Mac that refuses counts as dark', () => {
  const refuse = () => {
    throw new Error('no CoreFoundation');
  };

  expect(systemScheme('darwin', () => false)).toBe('light');
  expect(systemScheme('darwin', () => true)).toBe('dark');
  expect(systemScheme('darwin', refuse)).toBe('dark');
  expect(systemScheme('linux', () => false)).toBe('dark');
});
