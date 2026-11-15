import { join } from 'node:path';

import { BUILD_COMMIT, type BuildVersion, BuildVersionSchema } from '@visor/shared/build-version';

import { capture, type CaptureOptions } from '../src/server/processes/capture';
import { SYSTEM_PATH } from './identity';
import type { InfoPlist } from './info-plist';
import { readBuild } from './runtime-integrity';

/** How staging hands the commit to the native build, which runs in a copy without git. */
export const BUILD_COMMIT_VARIABLE = 'VISOR_BUILD_COMMIT';

// Only what's read of git's answer, so a test can stand in for it.
type Run = (command: string[], options: CaptureOptions) => Promise<{ ok: boolean; stdout: string }>;

/**
 * The commit `repository` is at, marked `-dirty` when it has changes not committed, or `no-commit`
 * without git or a commit, as in a source archive.
 */
export const readBuildCommit = async (repository: string, home?: string, run: Run = capture) => {
  const git = (args: string[]) =>
    run(['git', '-C', repository, ...args], {
      env: { PATH: SYSTEM_PATH, HOME: home },
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
    }).catch(() => undefined);

  const head = await git(['rev-parse', '--short=9', 'HEAD']);
  const hash = head?.ok ? head.stdout.trim() : '';

  if (!/^[0-9a-f]{7,40}$/.test(hash)) return 'no-commit';

  const status = await git(['status', '--porcelain']);

  // A status that can't be read can't vouch for the checkout either.
  return status?.ok && !status.stdout.trim() ? hash : `${hash}-dirty`;
};

/** The commit staging handed over, or `no-commit` when it handed over none it could vouch for. */
export const handedCommit = (value: string | undefined) =>
  value && BUILD_COMMIT.test(value) ? value : 'no-commit';

/**
 * Info.plist's version keys as macOS's About window reads them: "Version 0.1.0 (abc123def)", from
 * the release's version and the commit.
 */
export const versionKeys = ({ version, commit }: BuildVersion): InfoPlist => ({
  CFBundleShortVersionString: version,
  CFBundleVersion: commit,
});

/** Records the build's version and commit in the `build.json` in `resources`, for the backend's log. */
export const recordBuildVersion = async (resources: string, build: BuildVersion) => {
  const file = join(resources, 'build.json');

  await Bun.write(file, JSON.stringify({ ...(await readBuild(resources)), visorBuild: build }));
};

/** The version and commit the `build.json` in `resources` records, or nothing when it has none. */
export const recordedBuildVersion = async (resources: string) => {
  const parsed = BuildVersionSchema.safeParse((await readBuild(resources)).visorBuild);

  return parsed.success ? parsed.data : undefined;
};
