import { expect, test } from 'bun:test';

import { inCheckout, lintResult } from './checkout.fixture';
import { runFeatureDirectoryLint } from './feature-directories';

const LOOSE = 'Files sitting in a root sorted by feature:';
const STALE = 'Allowed root files that no longer exist:';
const KIND = 'Directories named for a kind of code instead of a feature:';

const lintFiles = (files: string[]) =>
  inCheckout(Object.fromEntries(files.map((file) => [file, ''])), (cwd) =>
    lintResult(() => runFeatureDirectoryLint(cwd)),
  );

const listed = (output: string, heading: string) => {
  const lines = output.split('\n');
  const start = lines.indexOf(heading);
  const paths: string[] = [];

  for (const line of start === -1 ? [] : lines.slice(start + 1)) {
    if (!/^ {2}\S+$/.test(line)) break;

    paths.push(line.trim());
  }

  return paths;
};

test('flags a new file sitting directly in a guarded root', async () => {
  const { code, output } = await lintFiles([
    'packages/shared/src/wire.ts',
    'packages/shared/src/pairing.ts',
    'tooling/release-notes.ts',
  ]);

  expect(code).toBe(1);
  expect(listed(output, LOOSE)).toEqual([
    'packages/shared/src/pairing.ts',
    'tooling/release-notes.ts',
  ]);
});

test('lets files in feature directories and outside guarded roots through', async () => {
  const files = [
    'packages/shared/src/pairing/pairing.ts',
    'packages/shared/src/chat/types.ts',
    'packages/shared/src/type-utils/narrow.ts',
    'packages/editor/README.md',
    'docs/loose.md',
    'docs/utils/notes.md',
  ];

  const { output } = await lintFiles(files);

  for (const file of files) {
    expect(output).not.toContain(file);
  }

  expect(output).not.toContain('docs/utils');
});

test('guards the src root of a package or app that has no list yet', async () => {
  const { output } = await lintFiles(['packages/new-thing/src/index.ts']);

  expect(listed(output, LOOSE)).toEqual(['packages/new-thing/src/index.ts']);
});

test('flags an allowed root file that no longer exists', async () => {
  const { output } = await lintFiles(['packages/shared/src/bytes.ts']);
  const stale = listed(output, STALE);

  expect(stale).toContain('packages/shared/src/wire.ts');
  expect(stale).not.toContain('packages/shared/src/bytes.ts');
});

test('flags kind directories at any depth and in any case, once each', async () => {
  const { output } = await lintFiles([
    'apps/app/src/web/chat/utils/format.ts',
    'apps/app/src/web/chat/utils/parse.ts',
    'apps/ios/Visor/Sessions/Helpers/Row.swift',
    'tooling/types/index.ts',
  ]);

  expect(listed(output, KIND).toSorted()).toEqual([
    'apps/app/src/web/chat/utils',
    'apps/ios/Visor/Sessions/Helpers',
    'tooling/types',
  ]);
});

test('tells the author where a loose file goes and when the list applies', async () => {
  const { output } = await lintFiles(['tooling/loose.ts']);

  expect(output).toContain("Put each file in its feature's directory, or start one.");
  expect(output).toContain('Only a genuinely cross-feature or entry file belongs on ROOT_FILES');
});
