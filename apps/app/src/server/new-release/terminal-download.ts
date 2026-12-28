import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { findReleaseFile, saveReleaseFile } from '@visor/shared/build/release-file.node';
import { TERMINAL_PACKAGE, terminalPackageName } from '@visor/shared/build/terminal-package.node';
import type { TerminalPlatform } from '@visor/shared/build/terminal-package.node';

import { capture } from '~/lib/processes/capture';
import { lastWords } from '~/server/vms/last-words';

import type { UpdateItself, UpdateRun } from './install';

const DOWNLOAD_MS = 60 * 60_000;
const UNPACK_MS = 10 * 60_000;

const platform = (): TerminalPlatform => {
  if (process.platform === 'darwin') return 'macos-arm64';

  return process.arch === 'arm64' ? 'linux-arm64' : 'linux-x64';
};

const workFolder = (root: string) => join(dirname(root), `.${basename(root)}-update`);

const run = async (command: string[], what: string) => {
  const { ok, stdout, stderr } = await capture(command, { timeout: UNPACK_MS });

  if (!ok) throw new Error(`${what}: ${lastWords(stderr) || 'it was stopped.'}`);

  return stdout;
};

const unpackRelease = async (
  version: string,
  work: string,
  { download, report }: { download: typeof fetch } & Pick<UpdateRun, 'report'>,
) => {
  const source = { download, timeoutMs: DOWNLOAD_MS };
  const name = terminalPackageName(version, platform());
  const archive = join(work, name);
  const next = join(work, TERMINAL_PACKAGE.directory);

  await saveReleaseFile(await findReleaseFile(version, name, source), archive, {
    ...source,
    onPercent: (percent) => report('downloading', percent),
  });
  report('unpacking');
  await run(['tar', '-xzf', archive, '-C', work], `${name} couldn’t be unpacked`);
  await rm(archive);

  const said = await run(
    [join(next, TERMINAL_PACKAGE.visor), '--version'],
    `Visor ${version} doesn’t run on this computer`,
  );

  if (!said.includes(version)) throw new Error(`${name} holds another version.`);

  return next;
};

// oxlint-disable-next-line visor/comments -- the documented folder, ~/.local/share/visor, also holds pi-sessions
/** Replaces only what a release brings, so anything else in the folder stays. */
const exchange = async (root: string, next: string, previous: string) => {
  const undo: (() => Promise<void>)[] = [];

  const move = async (from: string, to: string) => {
    await rename(from, to);
    undo.unshift(() => rename(to, from));
  };

  await mkdir(previous);

  try {
    for (const name of await readdir(next)) {
      if (existsSync(join(root, name))) await move(join(root, name), join(previous, name));

      await move(join(next, name), join(root, name));
    }
  } catch (error) {
    for (const step of undo) await step();

    throw error;
  }
};

export const replaceDownload =
  (root: string, download: typeof fetch = fetch): UpdateItself =>
  async (version, { report, swap }) => {
    const work = workFolder(root);

    await rm(work, { recursive: true, force: true });
    await mkdir(work, { mode: 0o700 }).catch((error: unknown) => {
      throw new Error(`Visor can’t write to ${dirname(root)}. Update it there by hand.`, {
        cause: error,
      });
    });

    const next = await unpackRelease(version, work, { download, report }).catch(
      async (error: unknown) => {
        await rm(work, { recursive: true, force: true });

        throw error;
      },
    );

    swap(() => exchange(root, next, join(work, 'previous')));
  };

export const removeReplaced = (root: string) =>
  rm(workFolder(root), { recursive: true, force: true });
