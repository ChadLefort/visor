import { expect, test } from 'bun:test';

import { highlightLanguage } from './highlight-language';

test.each([
  ['src/main.swift', 'swift'],
  ['index.php', 'php'],
  ['init.lua', 'lua'],
  ['lib/main.dart', 'dart'],
  ['build.zig', 'zig'],
  ['notes.unknown-type', 'text'],
])('colors %s as %s', (path, language) => {
  expect(highlightLanguage(path)).toBe(language);
});
