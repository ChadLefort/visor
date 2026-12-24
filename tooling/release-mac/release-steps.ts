import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { desktopPlatform, macDmgName } from '@visor/shared/build/desktop-runtime';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';
import * as z from 'zod/mini';

import { releaseFiles } from '../release/release-files';
import { ROOT } from '../repo';
import { buildMacFiles, unfinished } from './build-mac-files';
import { checkDmg, checkTerminal } from './check-mac-files';
import { finishRelease } from './finish-release';
import type { Github } from './github-release';
import { requireSpace, requireTools } from './requirements';
import type { Signing } from './requirements';

const ManifestSchema = z.object({ version: z.string() });

const releaseVersion = async () => {
  const { version } = ManifestSchema.parse(
    await Bun.file(join(ROOT, 'apps/app/package.json')).json(),
  );

  const changelog = await Bun.file(join(ROOT, 'CHANGELOG.md')).text();

  if (!changelog.split('\n').includes(`## ${version}`)) {
    throw new Error(`CHANGELOG.md has no section for ${version}.`);
  }

  return version;
};

type Release = {
  github: Github;
  sign: () => Promise<Signing>;
  notarized: boolean;
  draftOnly: boolean;
};

export const releaseFromMac = async ({ github, sign, notarized, draftOnly }: Release) => {
  if (desktopPlatform() !== 'macos-arm64') {
    throw new Error("A release's Mac files are built on an Apple silicon Mac.");
  }

  await requireTools(github);

  const version = await releaseVersion();
  const tag = `v${version}`;
  const commit = await github.tagCommit(tag);

  await github.refusePublished(tag);

  const { url, status } = await github.releaseRun(tag, commit);

  if (status !== 'completed') console.log(`GitHub's half waits for your approval: ${url}`);

  // oxlint-disable-next-line visor/comments -- macOS clears the temporary folder by itself
  // Kept between tries, by commit, so a moved tag never picks up another commit's files.
  const directory = join(
    homedir(),
    'Library/Caches/dev.visor.release',
    `${tag}-${commit.slice(0, 12)}`,
  );

  const names = await unfinished(releaseFiles(version).mac, directory);

  if (names.length) {
    await requireSpace();

    const signing = await sign();

    console.log(`Building ${names.join(' and ')} from ${tag} in ${directory}...`);
    await buildMacFiles({ names, version, commit, directory, signing });
  }

  console.log("Checking the Mac's files...");

  try {
    await checkDmg(join(directory, macDmgName(version)), notarized);
    await checkTerminal(join(directory, terminalPackageName(version, 'macos-arm64')), notarized);
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\nTo build the files again, delete ${directory}.`,
      { cause: error },
    );
  }

  const finished = await finishRelease({ github, tag, commit, version, directory, draftOnly });

  if (finished.published) await rm(directory, { recursive: true, force: true });

  return finished;
};
