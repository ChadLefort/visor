import { afterEach, beforeEach, expect, it, mock, spyOn } from 'bun:test';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { readDurableCli, runDurableCli, startDurable } from '@visor/cli-shared/cli/durable-cli';
import { pathAsSet } from '@visor/testing/isolation/isolation';

import { restoreEnv } from '../env.fixture';

const originalEnv = { ...process.env };

let applications: string;

let executable: string;

let backend: string;

let output: string;

beforeEach(async () => {
  applications = await mkdtemp(join(tmpdir(), 'visor-cli applications '));
  output = join(applications, 'ran');

  const app = join(applications, 'Visor.app', 'Contents');

  executable = join(app, 'MacOS', 'bun');
  backend = join(app, 'Resources', 'app', 'server', 'backend-cli.js');
  await mkdir(dirname(executable), { recursive: true });
  await mkdir(dirname(backend), { recursive: true });
  await writeFile(
    executable,
    `#!/bin/sh\nprintf '%s\\n' "$@" > '${output}.args'\n/usr/bin/env > '${output}.env'\nexit 17\n`,
    { mode: 0o700 },
  );
  await writeFile(backend, 'never executed');
  spyOn(process.stderr, 'write').mockImplementation(() => true);
});

afterEach(async () => {
  restoreEnv(originalEnv);
  mock.restore();
  await rm(applications, { recursive: true, force: true });
});

const lines = async (file: string) => (await readFile(file, 'utf8')).trim().split('\n');

it('forwards every argument to the installed backend CLI and returns its exit code', async () => {
  const args = ['share', '--hostname', 'visor.local', '--certificate', '/cert path/lan.pem'];

  expect(await runDurableCli(args, { applications })).toBe(17);
  expect(await lines(`${output}.args`)).toEqual(['--no-env-file', backend, ...args]);
});

it('runs the native app when the web-based one is installed beside it', async () => {
  const web = join(applications, 'Visor Web.app/Contents');

  await mkdir(join(web, 'MacOS'), { recursive: true });
  await mkdir(join(web, 'Resources/app/server'), { recursive: true });
  await writeFile(join(web, 'MacOS/bun'), '#!/bin/sh\nexit 3\n', { mode: 0o700 });
  await writeFile(join(web, 'Resources/app/server/backend-cli.js'), 'never executed');

  expect(await runDurableCli(['status'], { applications })).toBe(17);

  await rm(join(applications, 'Visor.app'), { recursive: true });

  expect(await runDurableCli(['status'], { applications })).toBe(1);
});

it('passes only a minimal environment to the backend', async () => {
  const blocked = ['DURABLE_ENV_MASCOT', 'NODE_OPTIONS', 'BUN_OPTIONS', 'OPENAI_API_KEY'];

  delete process.env.PI_CODING_AGENT_DIR;

  for (const key of blocked) process.env[key] = 'must-not-reach-backend';

  await runDurableCli(['status'], { applications });

  const variables = Object.fromEntries(
    (await lines(`${output}.env`)).map((line) => line.split(/=(.*)/s).slice(0, 2)),
  );

  expect(variables.TMPDIR).toBe(tmpdir());
  expect(pathAsSet(variables.PATH ?? '')).toBe('/usr/bin:/bin:/usr/sbin:/sbin');
  expect(variables.HOME).toBeString();

  for (const key of blocked) expect(variables).not.toHaveProperty(key);

  expect(variables).not.toHaveProperty('PI_CODING_AGENT_DIR');

  process.env.PI_CODING_AGENT_DIR = '~/custom-pi';
  await runDurableCli(['restore', '20261120-090000'], { applications });

  const withAgent = Object.fromEntries(
    (await lines(`${output}.env`)).map((line) => line.split(/=(.*)/s).slice(0, 2)),
  );

  expect(withAgent.PI_CODING_AGENT_DIR).toBe('~/custom-pi');

  process.env.PI_CODING_AGENT_DIR = '/bad\npath';
  expect(await runDurableCli(['restore', '20261120-090000'], { applications })).toBe(1);
  expect(process.stderr.write).toHaveBeenCalledWith(expect.stringContaining('control characters'));
});

it.each(['executable', 'backend'])(
  'reports a missing %s without running anything',
  async (missing) => {
    await rm(missing === 'executable' ? executable : backend);

    expect(await runDurableCli(['status'], { applications })).toBe(1);
    expect(process.stderr.write).toHaveBeenCalledWith(
      expect.stringContaining(`Install Visor.app in ${applications}`),
    );
    expect(await Bun.file(`${output}.args`).exists()).toBe(false);
  },
);

it('refuses an executable it cannot run', async () => {
  await chmod(executable, 0o600);

  expect(await runDurableCli(['start'], { applications })).toBe(1);
  expect(await Bun.file(`${output}.args`).exists()).toBe(false);
});

it('reads what the backend CLI prints, and throws when it fails or is missing', async () => {
  await writeFile(
    executable,
    `#!/bin/sh\nif [ "$3" = fail ]; then echo refused >&2; exit 1; fi\necho "$@"\n`,
    { mode: 0o700 },
  );

  expect(await readDurableCli(['appearance', '--theme', 'nord'], { applications })).toBe(
    `--no-env-file ${backend} appearance --theme nord`,
  );
  await expect(readDurableCli(['fail'], { applications })).rejects.toThrow();

  await rm(backend);
  await expect(readDurableCli(['appearance'], { applications })).rejects.toThrow(
    `Install Visor.app in ${applications}`,
  );
});

it('starts nothing where Visor is not installed', async () => {
  await rm(backend);

  expect(await startDurable({ applications })).toBe(false);
});

it('runs the backend unpacked beside it, whatever app is installed', async () => {
  const root = join(applications, 'visor');
  const bun = join(root, 'bun');
  const cli = join(root, 'apps/app/src/server/local-backend/cli.ts');

  await Bun.write(join(root, 'apps/app/build.json'), '{}');
  await Bun.write(cli, 'never executed');
  await writeFile(bun, '#!/bin/sh\necho "$@"\n', { mode: 0o700 });

  const from = join(root, 'packages/cli-shared/src/cli');

  expect(await readDurableCli(['status'], { from })).toBe(`--no-env-file ${cli} status`);
});
