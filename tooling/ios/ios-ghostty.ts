// oxlint-disable-next-line visor/comments
// Builds libghostty-vt for the iPhone app, at a pinned Ghostty commit, into
// apps/ios/GhosttyVT/ghostty-vt.xcframework: `bun run ios:ghostty`. It needs Zig 0.17.1 and Xcode,
// and takes a few minutes. The framework is git-ignored, so each Mac that builds the app runs it once,
// and again when the pin moves.
import { existsSync, lstatSync, readlinkSync } from 'node:fs';
import { cp, mkdir, rm, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { git, ROOT, run } from '../repo';
import { GHOSTTY_PACKAGE, xcodeEnv } from './xcode';

const GHOSTTY = 'https://github.com/ghostty-org/ghostty.git';
// libghostty-vt 1.0.2, which restores the snapshots Rex 0.1.0-preview.19 sends.
const COMMIT = '9ad3c422222e45b32c5f9ab9f4cd32e0e3694ef7';
// Ghostty's build.zig.zon names this as its minimum; Homebrew's zig is it.
const ZIG = '0.17.1';

const fail = (message: string) => {
  console.error(message);
  process.exit(1);
};

const commonDir = git(ROOT, ['rev-parse', '--path-format=absolute', '--git-common-dir'])?.trim();

if (!commonDir) fail('libghostty-vt builds inside a Git checkout.');

const TOOLS = join(dirname(commonDir ?? ''), '.tools');
const SOURCE = join(TOOLS, 'ghostty');
const BUILT = join(TOOLS, 'ghostty-vt', COMMIT, 'ghostty-vt.xcframework');
const FRAMEWORK = join(ROOT, GHOSTTY_PACKAGE, 'ghostty-vt.xcframework');

const zigVersion = () => {
  const found = Bun.which('zig');

  return found ? Bun.spawnSync([found, 'version']).stdout.toString().trim() : undefined;
};

const checkout = async () => {
  await mkdir(SOURCE, { recursive: true });

  if (!existsSync(join(SOURCE, '.git'))) git(SOURCE, ['init', '--quiet']);

  if (git(SOURCE, ['rev-parse', 'HEAD'])?.trim() === COMMIT) return;

  for (const args of [
    ['fetch', '--depth', '1', GHOSTTY, COMMIT],
    ['checkout', '--quiet', '--force', 'FETCH_HEAD'],
  ]) {
    if ((await run(['git', '-C', SOURCE, ...args])) !== 0) fail(`git ${args[0]} failed.`);
  }
};

const build = async () => {
  if (process.platform !== 'darwin') fail('libghostty-vt for iOS builds on a Mac with Xcode.');

  const version = zigVersion();

  if (version !== ZIG) {
    fail(`libghostty-vt needs Zig ${ZIG}, and this Mac has ${version ?? 'none'}. brew install zig`);
  }

  await checkout();

  // oxlint-disable-next-line visor/comments
  // Zig builds from its working directory, so the build file's directory; the output lands in zig-out there.
  const built = await Bun.spawn(
    ['zig', 'build', '-Demit-lib-vt', '-Demit-xcframework=true', '-Doptimize=ReleaseFast'],
    { cwd: SOURCE, env: xcodeEnv(), stdout: 'inherit', stderr: 'inherit' },
  ).exited;

  if (built !== 0) fail('zig build failed.');

  await rm(BUILT, { recursive: true, force: true });
  await cp(join(SOURCE, 'zig-out/lib/ghostty-vt.xcframework'), BUILT, { recursive: true });
  console.log(`Built libghostty-vt at ${COMMIT.slice(0, 9)} into ${dirname(BUILT)}.`);
};

const linked = () =>
  lstatSync(FRAMEWORK, { throwIfNoEntry: false })?.isSymbolicLink() === true &&
  readlinkSync(FRAMEWORK) === BUILT;

export const linkGhostty = async () => {
  if (linked()) return;

  if (!existsSync(BUILT)) await build();

  await rm(FRAMEWORK, { recursive: true, force: true });
  await symlink(BUILT, FRAMEWORK);
};

if (import.meta.main) await linkGhostty();
