// The iPhone app's Swift checks, with the swift-format that ships with Xcode:
// `bun tooling/swift.ts format [--check | --staged]`, `lint` and `test`. On a machine without Xcode
// each says it skipped, as the desktop type check does, so `bun run check` still passes there.
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';

import { SKIPPED } from './check-output';
import { git, ROOT } from './repo';

const IOS = 'apps/ios';

const FOLDERS = [
  `${IOS}/Visor`,
  `${IOS}/VisorWidgets`,
  `${IOS}/Shared`,
  `${IOS}/VisorKit`,
  `${IOS}/GhosttyVT`,
];

// The terminal's package links libghostty-vt, which `bun run ios:ghostty` builds and git ignores.
const GHOSTTY = `${IOS}/GhosttyVT`;

// xcode-select often points at the Command Line Tools, which have no swift-format; Xcode does.
const XCODE = '/Applications/Xcode.app/Contents/Developer';

const env = {
  ...process.env,
  ...(!process.env.DEVELOPER_DIR && existsSync(XCODE) ? { DEVELOPER_DIR: XCODE } : {}),
};

const xcrun = (args: string[]) =>
  Bun.spawnSync(['xcrun', ...args], { cwd: ROOT, env, stdout: 'pipe', stderr: 'pipe' });

const available = () =>
  process.platform === 'darwin' && xcrun(['--find', 'swift-format']).exitCode === 0;

/** Every Swift file the checks cover, relative to the root, without build output. */
const swiftFiles = async () => {
  const files: string[] = [];

  for (const folder of FOLDERS)
    for await (const file of new Bun.Glob('**/*.swift').scan({ cwd: `${ROOT}/${folder}` }))
      if (!file.startsWith('.build/')) files.push(`${folder}/${file}`);

  return files.sort();
};

const staged = () =>
  (git(ROOT, ['diff', '--cached', '--name-only', '--diff-filter=ACMR']) ?? '')
    .split('\n')
    .filter((file) => file.startsWith(`${IOS}/`) && file.endsWith('.swift'));

const run = (args: string[]) => {
  const ran = Bun.spawnSync(args, { cwd: ROOT, env, stdout: 'inherit', stderr: 'inherit' });

  return ran.exitCode ?? 1;
};

/** Files whose formatting differs from what swift-format writes, and in check mode only says so. */
const format = async (mode: string | undefined) => {
  const files = mode === '--staged' ? staged() : await swiftFiles();

  if (!files.length) return 0;

  if (mode !== '--check') {
    const code = run(['xcrun', 'swift-format', 'format', '--in-place', '--parallel', ...files]);

    if (mode === '--staged' && code === 0) git(ROOT, ['add', '--', ...files]);

    return code;
  }

  const unformatted = files.filter((file) => {
    const formatted = xcrun(['swift-format', 'format', file]);

    return (
      formatted.exitCode !== 0 ||
      formatted.stdout.toString() !== readFileSync(`${ROOT}/${file}`, 'utf8')
    );
  });

  for (const file of unformatted) console.log(relative(ROOT, `${ROOT}/${file}`));

  if (unformatted.length)
    console.log(
      `${unformatted.length} Swift files need formatting. Run bun run swift:format to fix them.`,
    );

  return unformatted.length ? 1 : 0;
};

const lint = async () =>
  run(['xcrun', 'swift-format', 'lint', '--strict', '--parallel', ...(await swiftFiles())]);

// VisorKit's and the terminal's tests run on this Mac; the app's own build is Xcode's.
const test = () => {
  const kit = run(['xcrun', 'swift', 'test', '--package-path', `${IOS}/VisorKit`]);

  if (!existsSync(`${ROOT}/${GHOSTTY}/ghostty-vt.xcframework`)) {
    console.log(`${GHOSTTY} ${SKIPPED} run bun run ios:ghostty to build libghostty-vt first.`);

    return kit;
  }

  return kit || run(['xcrun', 'swift', 'test', '--package-path', GHOSTTY]);
};

const [command, mode] = process.argv.slice(2);

if (!available()) {
  console.log(
    `swift ${command} ${SKIPPED} swift-format needs Xcode, which this machine doesn't have.`,
  );
  process.exit(0);
}

if (command === 'format') process.exit(await format(mode));

if (command === 'lint') process.exit(await lint());

if (command === 'test') process.exit(test());

console.error('Usage: bun tooling/swift.ts format [--check | --staged] | lint | test');
process.exit(2);
