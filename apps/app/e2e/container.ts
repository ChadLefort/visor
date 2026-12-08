import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import * as z from 'zod/mini';

const root = resolve(import.meta.dir, '../../..');

// oxlint-disable-next-line visor/comments -- host Bun can be an unpublished canary
// Not the host's Bun, which can be a canary build npm doesn't publish.
const BUN = '1.4.4';

const { devDependencies } = z
  .object({ devDependencies: z.object({ playwright: z.string() }) })
  .parse(await Bun.file(join(root, 'package.json')).json());

const PLAYWRIGHT = devDependencies.playwright;
const IMAGE = `visor-e2e:playwright-${PLAYWRIGHT}-bun-${BUN}`;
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
  process.exit(process.env.CI ? 1 : 0);
}

const built = docker([
  'build',
  '--platform',
  PLATFORM,
  '--tag',
  IMAGE,
  '--build-arg',
  `PLAYWRIGHT_VERSION=${PLAYWRIGHT}`,
  '--build-arg',
  `BUN_VERSION=${BUN}`,
  resolve(root, 'apps/app/e2e'),
]);

if ((await built.exited) !== 0) process.exit(1);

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
