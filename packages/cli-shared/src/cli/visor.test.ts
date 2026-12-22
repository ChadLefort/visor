import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { readCliCapabilities } from '@visor/shared/cli/cli-capabilities';
import { ManagedReplySchema } from '@visor/shared/cli/managed-protocol';
import { SkillStatusReportSchema } from '@visor/shared/skills/managed-skills';

const entry = resolve(import.meta.dir, 'visor.fixture.ts');

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const run = async (args: string[], input = '') => {
  const home = await mkdtemp(join(tmpdir(), 'visor-outside-home-'));

  directories.push(home);

  const child = Bun.spawn([process.execPath, '--no-env-file', entry, ...args], {
    cwd: home,
    env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: home },
    stdin: new TextEncoder().encode(input),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { stdout, stderr, exitCode };
};

it('answers capabilities with its id, name, version and what its hooks add', async () => {
  const { stdout, exitCode } = await run(['capabilities']);

  expect(exitCode).toBe(0);
  expect(readCliCapabilities(JSON.parse(stdout))).toEqual({
    status: 'ready',
    cli: { id: 'outside', version: '9.1.0', name: 'Acme' },
    capabilities: ['workspaces', 'deploy', 'environment-check', 'skills', 'vm-copies', 'phone'],
    others: [],
  });
});

it('picks its claimed provider for a repository it claims, and the generic one otherwise', async () => {
  const claimed = await mkdtemp(join(tmpdir(), 'visor-outside-claimed-'));
  const other = await mkdtemp(join(tmpdir(), 'visor-outside-other-'));

  directories.push(claimed, other);
  await writeFile(join(claimed, 'outside.json'), '{}');
  await mkdir(join(other, 'src'));

  const provider = async (sourceRepo: string) => {
    const { stdout } = await run(['managed', 'provider'], JSON.stringify({ sourceRepo }));

    return ManagedReplySchema.parse(JSON.parse(stdout));
  };

  expect(await provider(claimed)).toEqual({
    ok: true,
    result: { id: 'outside', generic: false },
  });
  expect(await provider(other)).toEqual({ ok: true, result: { id: 'generic', generic: true } });
});

it('runs its own command and its deploy hook', async () => {
  const hello = await run(['hello']);

  expect(hello).toMatchObject({ exitCode: 0, stdout: 'hello from outside\n' });

  const deploy = await run(['deploy-json'], '{}');

  expect(deploy.exitCode).toBe(0);
  expect(JSON.parse(deploy.stdout)).toEqual({ type: 'done', from: 'outside' });
});

it('merges its own skills alongside Visor bundled skills in visor skill', async () => {
  const status = await run(['skill', 'status', '--json']);

  expect(status.exitCode).toBe(0);

  const report = SkillStatusReportSchema.parse(JSON.parse(status.stdout));

  expect(report.cli).toEqual({ id: 'outside', name: 'Acme' });
  expect(report.skills.find((item) => item.name === 'visor-cli')).toMatchObject({
    origin: 'visor',
    status: 'missing',
  });
  expect(report.skills.find((item) => item.name === 'outside-cli')).toMatchObject({
    origin: 'cli',
    status: 'missing',
    description: 'Use the Acme visor.',
  });

  const shown = await run(['skill', 'show', 'outside-cli', 'references/extra.md']);

  expect(shown).toMatchObject({ exitCode: 0, stdout: 'Acme details.\n' });
});
