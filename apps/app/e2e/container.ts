import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

// Runs `playwright test` on the end-to-end config with the given arguments in the pinned Linux container, the only place
// visual baselines are made and compared: `bun run e2e:visual`. The container
// gets a copy of the files Git tracks or would track and its own Linux install, and sees only one
// scratch folder of the checkout; the report, traces and (with --update-snapshots) the baselines
// come back through it.

// The repository root, where the Playwright config and the lockfile live.
const root = resolve(import.meta.dir, '../../..');
const IMAGE = 'visor-e2e:playwright-1.65.1-bun-1.4.4';
const PLATFORM = 'linux/arm64';
const BASELINES = 'apps/app/e2e/visual/__screenshots__';

const SKIPPED =
  'Skipping the visual suite: Docker is not running. Its baselines are made and compared only in the pinned Linux container, since macOS renders fonts differently. Start Docker and run `bun run e2e:visual` again; `bun run e2e` runs the functional tests without it.';

const args = process.argv.slice(2);
const updating = args.some((arg) => arg.startsWith('--update-snapshots'));

const docker = (command: string[], options: Parameters<typeof Bun.spawn>[1] = {}) =>
  Bun.spawn(['docker', ...command], { stdout: 'inherit', stderr: 'inherit', ...options });

if ((await docker(['info'], { stdout: 'ignore', stderr: 'ignore' }).exited) !== 0) {
  console.warn(SKIPPED);
  // CI asked for this suite, so there it's a failure rather than a skip.
  process.exit(process.env.CI ? 1 : 0);
}

const built = docker([
  'build',
  '--platform',
  PLATFORM,
  '--tag',
  IMAGE,
  resolve(root, 'apps/app/e2e'),
]);

if ((await built.exited) !== 0) process.exit(1);

// Tracked and new files, as Git sees them, so ignored output and other installs stay behind.
const listed = Bun.spawnSync(
  ['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root },
);

if (listed.exitCode !== 0) throw new Error(`git ls-files failed: ${listed.stderr.toString()}`);

const files = listed.stdout
  .toString()
  .split('\0')
  .filter((file) => file && existsSync(resolve(root, file)));

const archive = Bun.spawn(
  ['tar', '--create', '--no-xattrs', '--file', '-', '--null', '--files-from', '-'],
  {
    cwd: root,
    stdin: new Blob([files.join('\0')]),
    stdout: 'pipe',
    // macOS tar otherwise adds ._ files for extended attributes.
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  },
);

// Runs inside: install for Linux, build Storybook, test, then leave the results in /out, the only
// folder of the checkout's it can see.
const script = `
set -u
mkdir /work && tar --extract --file - --directory /work && cd /work
bun install --frozen-lockfile && bun run storybook:build || exit 1
status=0
bun --bun node_modules/.bin/playwright test --config playwright.e2e.config.ts "$@" || status=$?
[ -d playwright-report/e2e ] && cp -R playwright-report/e2e /out/playwright-report
[ -d test-results/e2e ] && cp -R test-results/e2e /out/test-results
[ "$status" = 0 ] && [ -d "$BASELINES" ] && cp -R "$BASELINES" /out/baselines
chown -R "$HOST_USER" /out
exit $status
`;

// A scratch folder under the ignored test-results, so ignored files like .env and .data stay out
// of reach of the install scripts, the build, the demo and the tests.
const out = resolve(root, 'test-results/container');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const run = docker(
  [
    'run',
    '--rm',
    '--interactive',
    '--platform',
    PLATFORM,
    '--init',
    // Linux packages are cached between runs; nothing else outlives the container.
    '--volume',
    'visor-e2e-bun-cache:/root/.bun/install/cache',
    '--volume',
    `${out}:/out`,
    '--env',
    `BASELINES=${BASELINES}`,
    '--env',
    `HOST_USER=${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
    ...(process.env.CI ? ['--env', 'CI'] : []),
    IMAGE,
    'bash',
    '-c',
    script,
    'bash',
    ...args,
  ],
  { stdin: archive.stdout },
);

const [code] = await Promise.all([run.exited, archive.exited]);

/** Replaces `to` in the checkout with what the container left at `from`, when it left anything. */
const handBack = async (from: string, to: string) => {
  if (!existsSync(join(out, from))) return;

  await rm(resolve(root, to), { recursive: true, force: true });
  await mkdir(dirname(resolve(root, to)), { recursive: true });
  await rename(join(out, from), resolve(root, to));
};

await handBack('playwright-report', 'playwright-report/e2e');
await handBack('test-results', 'test-results/e2e');

if (updating) await handBack('baselines', BASELINES);

await rm(out, { recursive: true, force: true });

process.exit(code);
