import { readdir, rm } from 'node:fs/promises';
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
import { createGithub } from './github-release';
import { developerIdSigning, requireSpace, requireTools } from './requirements';

const ManifestSchema = z.object({ version: z.string() });

const releaseNotes = async (version: string) => {
  const changelog = await Bun.file(join(ROOT, 'CHANGELOG.md')).text();
  const section = changelog.split(/^## /m).find((each) => each.startsWith(`${version}\n`));

  if (!section) throw new Error(`CHANGELOG.md has no section for ${version}.`);

  return section.slice(version.length).trim();
};

const releaseVersion = async () => {
  const [version, cli] = await Promise.all(
    ['apps/app', 'apps/cli'].map(async (workspace) => {
      const manifest = Bun.file(join(ROOT, workspace, 'package.json'));

      return ManifestSchema.parse(await manifest.json()).version;
    }),
  );

  if (version !== cli) throw new Error(`apps/app is ${version}, but apps/cli is ${cli}.`);

  return version;
};

// oxlint-disable-next-line visor/comments -- macOS clears the temporary folder by itself
// Kept between tries, by commit, so a moved tag never picks up another commit's files.
const KEPT = join(homedir(), 'Library/Caches/dev.visor.release');

const removeKept = async (tag: string) => {
  const names = await readdir(KEPT);

  for (const name of names.filter((each) => each.startsWith(`${tag}-`))) {
    await rm(join(KEPT, name), { recursive: true, force: true });
  }
};

type Release = { built: string | undefined; draftOnly: boolean };

export const releaseFromMac = async ({ built, draftOnly }: Release) => {
  const github = createGithub();

  if (desktopPlatform() !== 'macos-arm64') {
    throw new Error("A release's Mac files are built on an Apple silicon Mac.");
  }

  await requireTools(github);

  const version = await releaseVersion();
  const notes = await releaseNotes(version);
  const tag = `v${version}`;
  const commit = await github.tagCommit(tag);

  await github.refusePublished(tag);

  if (!built) {
    const { url, status } = await github.releaseRun(tag, commit);

    if (status !== 'completed') console.log(`GitHub's half waits for your approval: ${url}`);
  }

  const directory = join(KEPT, `${tag}-${commit.slice(0, 12)}`);
  const names = await unfinished(releaseFiles(version).mac, directory);

  if (names.length) {
    await requireSpace();

    const signing = await developerIdSigning();

    console.log(`Building ${names.join(' and ')} from ${tag} in ${directory}...`);
    await buildMacFiles({ names, version, commit, directory, signing });
  }

  console.log("Checking the Mac's files...");

  try {
    await checkDmg(join(directory, macDmgName(version)));
    await checkTerminal(join(directory, terminalPackageName(version, 'macos-arm64')));
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\nTo build the files again, delete ${directory}.`,
      { cause: error },
    );
  }

  const finished = await finishRelease({
    github,
    tag,
    commit,
    version,
    notes,
    directory,
    built,
    draftOnly,
  });

  if (finished.published) await removeKept(tag);

  return finished;
};
