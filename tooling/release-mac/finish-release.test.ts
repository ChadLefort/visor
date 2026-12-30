import { expect, test } from 'bun:test';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { releaseFiles, withChecksums } from '../release/release-files';
import { fakeGh } from './fake-gh.fixture';
import type { FakeGithub } from './fake-gh.fixture';
import { finishRelease } from './finish-release';
import { createGithub } from './github-release';

const TAG = 'v0.1.0';
const COMMIT = 'c'.repeat(40);
const PACKED_FROM = COMMIT.slice(0, 9);
const files = releaseFiles('0.1.0');

const temporary = temporaryDirectories('visor-finish-release-');

const sha = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');

const writeFiles = async (directory: string, names: readonly string[]) => {
  for (const name of names) {
    await Bun.write(join(directory, name), `bytes of ${name}`);
    await Bun.write(
      join(directory, `${name}.sha256`),
      `# ${PACKED_FROM}\n${sha(`bytes of ${name}`)}  ${name}\n`,
    );
  }
};

const run = {
  databaseId: 7,
  headBranch: TAG,
  status: 'waiting',
  conclusion: null,
  url: 'https://github.test/run',
};

const setUp = async (state: Partial<FakeGithub> = {}) => {
  const root = await temporary();
  const directory = join(root, 'mac');

  const gh = await fakeGh(join(root, 'github'), {
    tagCommit: COMMIT,
    runs: [run],
    ends: 'success',
    ...state,
  });

  await mkdir(directory);
  await writeFiles(directory, files.mac);
  await writeFiles(gh.built, files.github);

  const finish = (draftOnly = false, built?: string) =>
    finishRelease({
      github: createGithub(gh.program),
      tag: TAG,
      commit: COMMIT,
      version: '0.1.0',
      notes: 'What is new.',
      directory,
      built,
      draftOnly,
    });

  return { gh, directory, finish };
};

test("waits for GitHub's draft, adds the Mac's files and publishes it all as latest", async () => {
  const { gh, finish } = await setUp();

  expect(await finish()).toMatchObject({ published: true });

  const names = [...files.mac, ...files.github];
  const sums = await Bun.file(join(gh.assets, 'SHA256SUMS')).text();

  expect(sums.trim().split('\n').toSorted()).toEqual(
    names.map((name) => `${sha(`bytes of ${name}`)}  ${name}`).toSorted(),
  );
  expect((await readdir(gh.assets)).toSorted()).toEqual(
    [...withChecksums(names), 'SHA256SUMS'].toSorted(),
  );
  expect((await gh.state()).release).toEqual({ isDraft: false, latest: true });
});

test('a draft stays private, and publishing it later uploads nothing again', async () => {
  const { gh, finish } = await setUp();

  expect(await finish(true)).toMatchObject({ published: false });
  expect((await gh.state()).release?.isDraft).toBe(true);

  await finish();

  const calls = await gh.calls();

  expect((await gh.state()).release?.isDraft).toBe(false);
  expect(calls.filter((call) => call === 'release upload')).toHaveLength(1);
  expect(calls.filter((call) => call === 'release download')).toHaveLength(1);
});

test("a new draft of GitHub's half replaces the files kept from the last one", async () => {
  const { gh, directory, finish } = await setUp();
  const [first = ''] = files.github;

  await finish(true);
  await Bun.write(join(gh.assets, first), 'rebuilt');
  await Bun.write(join(gh.assets, `${first}.sha256`), `${sha('rebuilt')}  ${first}\n`);
  await finish();

  expect(await Bun.file(join(directory, first)).text()).toBe('rebuilt');
  expect(await Bun.file(join(gh.assets, 'SHA256SUMS')).text()).toContain(
    `${sha('rebuilt')}  ${first}\n`,
  );
});

const builtTogether = async (state: Partial<FakeGithub> = {}) => {
  const release = await setUp({ runs: [], ...state });
  const linux = files.github.filter((name) => /^Visor-Terminal-.*linux/.test(name));
  const installs = linux.map((name) => sha(`bytes of ${name}`)).join(' ');

  for (const name of files.github.filter((each) => /win(?:dows)?-x64/.test(each))) {
    await Bun.write(
      join(release.gh.built, `${name}.sha256`),
      `# Installs ${installs}\n${sha(`bytes of ${name}`)}  ${name}\n`,
    );
  }

  return { ...release, linux: linux[0] ?? '' };
};

test('files built elsewhere make the draft themselves, with no run on GitHub', async () => {
  const { gh, finish } = await builtTogether();

  expect(await finish(false, gh.built)).toMatchObject({ published: true });

  expect((await readdir(gh.assets)).toSorted()).toEqual(
    [...withChecksums([...files.mac, ...files.github]), 'SHA256SUMS'].toSorted(),
  );
  expect((await gh.state()).release).toEqual({ isDraft: false, latest: true });
  await expect(finish(false, gh.built)).rejects.toThrow('already published');
});

test("files built elsewhere are refused when they don't belong together", async () => {
  const { gh, finish, linux } = await builtTogether();
  const checksum = join(gh.built, `${linux}.sha256`);

  await Bun.write(checksum, `# ${PACKED_FROM}\n${sha('packed again')}  ${linux}\n`);
  await expect(finish(false, gh.built)).rejects.toThrow('The Windows app was built with another');

  for (const commit of ['d'.repeat(9), `${PACKED_FROM}-dirty`]) {
    await Bun.write(checksum, `# ${commit}\n${sha(`bytes of ${linux}`)}  ${linux}\n`);
    await expect(finish(false, gh.built)).rejects.toThrow("wasn't packed from");
  }

  expect((await gh.state()).release).toBeUndefined();
});

test('a published release is never touched', async () => {
  const { gh, finish } = await setUp({
    release: { isDraft: false },
    runs: [{ ...run, status: 'completed', conclusion: 'success' }],
  });

  await expect(finish()).rejects.toThrow('already published');
  expect(await gh.calls()).toEqual(['run list', 'run list', 'release view']);
});

test('a run that failed or a tag that moved publishes nothing', async () => {
  const failed = await setUp({ ends: 'failure' });

  await expect(failed.finish()).rejects.toThrow('Release run is failure');

  const moved = await setUp({ tagCommit: 'd'.repeat(40) });

  await expect(moved.finish()).rejects.toThrow('moved to another commit');
  expect((await moved.gh.state()).release?.isDraft).toBe(true);
});

test('a missing, extra, broken or garbled file keeps the draft private', async () => {
  const [dmg = ''] = files.mac;
  const [deb = ''] = files.github;

  const missing = await setUp();

  await rm(join(missing.gh.built, deb));
  await expect(missing.finish()).rejects.toThrow(`Missing: ${deb}.`);

  const extra = await setUp();

  await Bun.write(join(extra.gh.built, 'extra.zip'), 'extra');
  await expect(extra.finish()).rejects.toThrow('Not promised: extra.zip.');

  const broken = await setUp();

  await Bun.write(join(broken.gh.built, deb), 'cut short');
  await expect(broken.finish()).rejects.toThrow(`${deb} doesn't match its .sha256`);

  const garbled = await setUp({ garbles: dmg });

  await expect(garbled.finish()).rejects.toThrow(`other bytes for ${dmg}`);

  for (const { gh } of [missing, extra, broken, garbled]) {
    expect((await gh.state()).release?.isDraft).toBe(true);
  }
});
