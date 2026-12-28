import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fakeGithub } from '@visor/shared/build/github.fixture';

import { downloadUpdate } from './release';

const INSTALLER = 'Visor-0.2.0-windows-x64-silent.exe';
const LINUX_BUILD = 'Visor-Terminal-0.2.0-linux-x64.tar.gz';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const sum = (name: string, content: string) =>
  `# of it\n${new Bun.CryptoHasher('sha256').update(content).digest('hex')}  ${name}\n`;

const update = async (version: string, installer = 'an installer') => {
  const downloads = await mkdtemp(join(tmpdir(), 'visor-windows-update-'));

  roots.push(downloads);

  await Bun.write(join(downloads, 'Visor-0.1.5-windows-x64-silent.exe'), 'older');
  await Bun.write(join(downloads, 'mine.txt'), 'not a download');

  const { download } = fakeGithub('0.2.0', {
    [INSTALLER]: installer,
    [`${INSTALLER}.sha256`]: sum(INSTALLER, 'an installer'),
    [LINUX_BUILD]: 'a Linux build',
    [`${LINUX_BUILD}.sha256`]: sum(LINUX_BUILD, 'a Linux build'),
  });

  const percents: number[] = [];

  const got = downloadUpdate({
    version,
    arch: 'x64',
    downloads,
    onPercent: (percent) => percents.push(percent),
    signal: new AbortController().signal,
    download,
  });

  return { downloads, percents, got };
};

test('it keeps the installer and the Linux build of the latest release, and no older ones', async () => {
  const { downloads, percents, got } = await update('0.1.0');

  expect(await got).toBe(join(downloads, INSTALLER));
  expect(percents).toEqual([100]);
  expect((await readdir(downloads)).toSorted()).toEqual([INSTALLER, LINUX_BUILD, 'mine.txt']);
});

test('it gives back no installer that is not the published one, and none for the latest version', async () => {
  const changed = await update('0.1.0', 'another installer');

  await expect(changed.got).rejects.toThrow('didn’t match its published checksum');
  expect(await readdir(changed.downloads)).not.toContain(INSTALLER);
  expect(await (await update('0.2.0')).got).toBeUndefined();
});
