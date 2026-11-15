import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  handedCommit,
  readBuildCommit,
  recordBuildVersion,
  recordedBuildVersion,
  versionKeys,
} from './build-version';

type Answers = Record<string, { ok: boolean; stdout: string } | Error>;

// Git's answers by subcommand; the tests never run git.
const git = (answers: Answers) => {
  const asked: string[][] = [];

  const run = async (command: string[]) => {
    asked.push(command);

    const answer = answers[command[3] ?? ''];

    if (!answer || answer instanceof Error) throw answer ?? new Error('not a repository');

    return answer;
  };

  return { run, asked };
};

test('a clean checkout is its short commit, and one with changes is marked', async () => {
  const clean = git({
    'rev-parse': { ok: true, stdout: 'abc123def\n' },
    status: { ok: true, stdout: '' },
  });

  expect(await readBuildCommit('/repo', '/home', clean.run)).toBe('abc123def');
  expect(clean.asked[0]).toEqual(['git', '-C', '/repo', 'rev-parse', '--short=9', 'HEAD']);

  const changed = git({
    'rev-parse': { ok: true, stdout: 'abc123def\n' },
    status: { ok: true, stdout: ' M apps/app/desktop/main.ts\n' },
  });

  expect(await readBuildCommit('/repo', '/home', changed.run)).toBe('abc123def-dirty');

  const unknown = git({
    'rev-parse': { ok: true, stdout: 'abc123def\n' },
    status: new Error('broken'),
  });

  expect(await readBuildCommit('/repo', '/home', unknown.run)).toBe('abc123def-dirty');
});

test('a source archive without git builds as no-commit', async () => {
  expect(await readBuildCommit('/archive', '/home', git({}).run)).toBe('no-commit');
  expect(
    await readBuildCommit('/archive', '/home', git({ 'rev-parse': { ok: false, stdout: '' } }).run),
  ).toBe('no-commit');
  expect(
    await readBuildCommit(
      '/archive',
      '/home',
      git({ 'rev-parse': { ok: true, stdout: 'HEAD\n' } }).run,
    ),
  ).toBe('no-commit');
});

test('only a commit staging could have read crosses into the build', () => {
  expect(handedCommit('abc123def-dirty')).toBe('abc123def-dirty');
  expect(handedCommit(undefined)).toBe('no-commit');
  expect(handedCommit('abc123def; rm -rf /')).toBe('no-commit');
});

// macOS's About window reads "Version 0.1.0 (abc123def)" from these two.
test('Info.plist gets the release as the short version and the commit as the bundle version', () => {
  expect(versionKeys({ version: '0.1.0', commit: 'abc123def' })).toEqual({
    CFBundleShortVersionString: '0.1.0',
    CFBundleVersion: 'abc123def',
  });
});

test('reads back the version and commit a build recorded, and nothing it did not', async () => {
  const resources = await mkdtemp(join(tmpdir(), 'visor-build-record-'));

  try {
    await Bun.write(join(resources, 'build.json'), JSON.stringify({ mainProcess: 'bun' }));
    expect(await recordedBuildVersion(resources)).toBeUndefined();

    await recordBuildVersion(resources, { version: '0.1.0', commit: 'abc123def' });
    expect(await recordedBuildVersion(resources)).toEqual({
      version: '0.1.0',
      commit: 'abc123def',
    });
    expect((await Bun.file(join(resources, 'build.json')).json()).mainProcess).toBe('bun');
  } finally {
    await rm(resources, { recursive: true, force: true });
  }
});
