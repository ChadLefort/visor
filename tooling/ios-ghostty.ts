// Builds libghostty-vt for the iPhone app, at a pinned Ghostty commit, into
// apps/ios/GhosttyVT/ghostty-vt.xcframework: `bun run ios:ghostty`. It needs Zig 0.17.1 and Xcode,
// and takes a few minutes. The framework is git-ignored, so each Mac that builds the app runs it once,
// and again when the pin moves. See docs/internal/ios-terminal.md.
import { existsSync } from 'node:fs';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { git, ROOT, run } from './repo';

const GHOSTTY = 'https://github.com/ghostty-org/ghostty.git';
// libghostty-vt 1.0.2, which restores the snapshots Rex 0.1.0-preview.19 sends.
const COMMIT = '9ad3c422222e45b32c5f9ab9f4cd32e0e3694ef7';
// Ghostty's build.zig.zon names this as its minimum; Homebrew's zig is it.
const ZIG = '0.17.1';

const SOURCE = join(ROOT, '.tools/ghostty');
const PACKAGE = join(ROOT, 'apps/ios/GhosttyVT');
const FRAMEWORK = join(PACKAGE, 'ghostty-vt.xcframework');
const STAMP = join(PACKAGE, '.ghostty-commit');

// xcode-select often points at the Command Line Tools, which have no iOS SDKs.
const XCODE = '/Applications/Xcode.app/Contents/Developer';

const env = {
  ...process.env,
  ...(!process.env.DEVELOPER_DIR && existsSync(XCODE) ? { DEVELOPER_DIR: XCODE } : {}),
};

const fail = (message: string) => {
  console.error(message);
  process.exit(1);
};

const zigVersion = () => {
  const found = Bun.which('zig');

  return found ? Bun.spawnSync([found, 'version']).stdout.toString().trim() : undefined;
};

/** The pinned commit in .tools/ghostty, fetched alone the first time or when the pin moves. */
const checkout = async () => {
  await mkdir(SOURCE, { recursive: true });

  if (!existsSync(join(SOURCE, '.git'))) git(SOURCE, ['init', '--quiet']);

  if (git(SOURCE, ['rev-parse', 'HEAD'])?.trim() === COMMIT) return;

  for (const args of [
    ['fetch', '--depth', '1', GHOSTTY, COMMIT],
    ['checkout', '--quiet', '--force', 'FETCH_HEAD'],
  ])
    if ((await run(['git', '-C', SOURCE, ...args])) !== 0) fail(`git ${args[0]} failed.`);
};

if (process.platform !== 'darwin') fail('libghostty-vt for iOS builds on a Mac with Xcode.');

const version = zigVersion();

if (version !== ZIG)
  fail(`libghostty-vt needs Zig ${ZIG}, and this Mac has ${version ?? 'none'}. brew install zig`);

await checkout();

// Zig builds from its working folder, so the build file's folder; the output lands in zig-out there.
const built = await Bun.spawn(
  ['zig', 'build', '-Demit-lib-vt', '-Demit-xcframework=true', '-Doptimize=ReleaseFast'],
  { cwd: SOURCE, env, stdout: 'inherit', stderr: 'inherit' },
).exited;

if (built !== 0) fail('zig build failed.');

await rm(FRAMEWORK, { recursive: true, force: true });
await cp(join(SOURCE, 'zig-out/lib/ghostty-vt.xcframework'), FRAMEWORK, { recursive: true });
await writeFile(STAMP, `${COMMIT}\n`);
console.log(`Built libghostty-vt at ${COMMIT.slice(0, 9)} into apps/ios/GhosttyVT.`);
