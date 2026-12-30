import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { isNewerVersion } from '@visor/shared/build/build-version';
import { windowsSilentName } from '@visor/shared/build/desktop-runtime';
import { readLatestRelease } from '@visor/shared/build/latest-release';
import { findReleaseFile, saveReleaseFile } from '@visor/shared/build/release-file.node';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';

import type { LinuxArch } from '../wsl/linux-build';

const DOWNLOAD_MS = 60 * 60_000;

const DOWNLOADED = /^Visor-(?:Terminal-.*\.tar\.gz|.*-silent\.exe)$/;

type UpdateOptions = {
  version: string;
  arch: LinuxArch;
  downloads: string;
  onPercent: (percent: number) => void;
  signal: AbortSignal;
  download?: typeof fetch;
};

// oxlint-disable-next-line visor/comments -- downloads while Visor runs, so it's away only for the install; the new app looks for its Linux build in the same folder
export const downloadUpdate = async ({
  version,
  arch,
  downloads,
  onPercent,
  signal,
  download = fetch,
}: UpdateOptions) => {
  const latest = await readLatestRelease(download, signal).catch(() => undefined);

  if (!latest) throw new Error('GitHub didn’t say which Visor is the latest. Try again later.');

  if (!isNewerVersion(latest, version)) return undefined;

  await mkdir(downloads, { recursive: true });

  const older = (await readdir(downloads)).filter((name) => DOWNLOADED.test(name));

  await Promise.allSettled(older.map((name) => rm(join(downloads, name), { force: true })));

  const save = async (name: string, onPercent?: (percent: number) => void) => {
    const source = { download, signal, timeoutMs: DOWNLOAD_MS };
    const path = join(downloads, name);

    await saveReleaseFile(await findReleaseFile(latest, name, source), path, {
      ...source,
      onPercent,
    });

    return path;
  };

  await save(terminalPackageName(latest, `linux-${arch}`), onPercent);

  return save(windowsSilentName(latest));
};
