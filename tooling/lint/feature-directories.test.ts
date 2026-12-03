import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { git } from '../repo';
import {
  checkFeatureDirectories,
  formatDirectoryViolations,
  treeFiles,
} from './feature-directories';

const ROOTS = { 'packages/shared/src': ['wire.ts'] };

const pathsOf = (files: string[], kind: string) =>
  checkFeatureDirectories(files, ROOTS)
    .filter((violation) => violation.kind === kind)
    .map(({ path }) => path);

test('flags a new file sitting directly in a guarded root', () => {
  const files = ['packages/shared/src/wire.ts', 'packages/shared/src/pairing.ts'];

  expect(pathsOf(files, 'root-file')).toEqual(['packages/shared/src/pairing.ts']);
});

test('lets files in feature directories and outside guarded roots through', () => {
  const files = [
    'packages/shared/src/wire.ts',
    'packages/shared/src/pairing/pairing.ts',
    'packages/editor/README.md',
    'docs/loose.md',
  ];

  expect(checkFeatureDirectories(files, ROOTS)).toEqual([]);
});

test('guards the real roots against a new loose file', () => {
  const violations = checkFeatureDirectories([
    'packages/shared/src/pairing.ts',
    'tooling/release-notes.ts',
  ]);

  expect(violations).toContainEqual({ kind: 'root-file', path: 'packages/shared/src/pairing.ts' });
  expect(violations).toContainEqual({ kind: 'root-file', path: 'tooling/release-notes.ts' });
});

test('guards the src root of a package or app that has no list yet', () => {
  expect(
    pathsOf(['packages/shared/src/wire.ts', 'packages/new-thing/src/index.ts'], 'root-file'),
  ).toEqual(['packages/new-thing/src/index.ts']);
});

test('flags an allowed root file that no longer exists', () => {
  expect(pathsOf([], 'stale-entry')).toEqual(['packages/shared/src/wire.ts']);
});

test('flags kind directories at any depth and in any case, once each', () => {
  const files = [
    'packages/shared/src/wire.ts',
    'apps/app/src/web/chat/utils/format.ts',
    'apps/app/src/web/chat/utils/parse.ts',
    'apps/ios/Visor/Sessions/Helpers/Row.swift',
    'tooling/types/index.ts',
  ];

  expect(pathsOf(files, 'kind-directory').toSorted()).toEqual([
    'apps/app/src/web/chat/utils',
    'apps/ios/Visor/Sessions/Helpers',
    'tooling/types',
  ]);
});

test('reads kind names only from directories under apps, packages and tooling', () => {
  const files = [
    'packages/shared/src/wire.ts',
    'packages/shared/src/chat/types.ts',
    'packages/shared/src/type-utils/narrow.ts',
    'docs/utils/notes.md',
  ];

  expect(checkFeatureDirectories(files, ROOTS)).toEqual([]);
});

test('tells the author where a loose file goes and when the list applies', () => {
  const message = formatDirectoryViolations([{ kind: 'root-file', path: 'tooling/loose.ts' }]);

  expect(message).toContain('tooling/loose.ts');
  expect(message).toContain("Put each file in its feature's directory, or start one.");
  expect(message).toContain('Only a genuinely cross-feature or entry file belongs on ROOT_FILES');
});

test('lists tracked and untracked files on disk, leaving out ignored and deleted ones', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'feature-directories-'));

  try {
    const put = async (file: string) => {
      await mkdir(dirname(join(dir, file)), { recursive: true });
      await writeFile(join(dir, file), '');
    };

    git(dir, ['init', '-q']);
    await Promise.all(
      ['.gitignore', 'tracked.ts', 'gone/utils/old.ts', 'new/utils/fresh.ts', 'out/built.ts'].map(
        put,
      ),
    );
    await writeFile(join(dir, '.gitignore'), 'out/\n');
    git(dir, ['add', '.gitignore', 'tracked.ts', 'gone/utils/old.ts']);
    await unlink(join(dir, 'gone/utils/old.ts'));

    expect(treeFiles(dir).toSorted()).toEqual(['.gitignore', 'new/utils/fresh.ts', 'tracked.ts']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
