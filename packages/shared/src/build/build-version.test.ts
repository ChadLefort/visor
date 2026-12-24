import { expect, test } from 'bun:test';

import { isNewerVersion, isReleaseBuild, knownCommit, releaseOf } from './build-version';

test('a known commit comes from a described build or a bare one, never a placeholder', () => {
  expect(knownCommit('0.1.0 (abc123def)')).toBe('abc123def');
  expect(knownCommit('abc123def-dirty')).toBe('abc123def-dirty');
  expect(
    ['0.1.0 (no-commit)', 'no-commit', 'from source', 'unrecorded', undefined].map(knownCommit),
  ).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

test('a release is a described build, not a checkout or a placeholder', () => {
  expect(isReleaseBuild('0.1.0 (abc123def)')).toBe(true);
  expect(['abc123def', 'abc123def-dirty', 'from source', 'unrecorded'].some(isReleaseBuild)).toBe(
    false,
  );
});

test('a described build names its release, and a checkout has none', () => {
  expect(releaseOf('0.1.0 (abc123def-dirty)')).toBe('0.1.0');
  expect(['abc123def', 'from source', undefined].map(releaseOf)).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
});

test.each([
  ['0.2.0', '0.1.9', true],
  ['0.10.0', '0.9.0', true],
  ['1.0', '0.10.0', true],
  ['0.1.0', '0.1.0', false],
  ['0.1', '0.1.0', false],
  ['0.9.0', '0.10.0', false],
])('version %s is newer than %s: %p', (version, than, newer) => {
  expect(isNewerVersion(version, than)).toBe(newer);
});
