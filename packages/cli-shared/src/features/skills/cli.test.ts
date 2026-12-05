import { afterEach, beforeEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  SKILL_MANIFEST_FILE,
  SkillActionReportSchema,
  SkillManifestSchema,
  SkillStatusReportSchema,
} from '@visor/shared/skills/managed-skills';

const entry = resolve(import.meta.dir, '../../../../../apps/cli/bin/visor.ts');

let home: string;
let project: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'cli-skill-home-'));
  project = await mkdtemp(join(tmpdir(), 'cli-skill-project-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
  await rm(project, { recursive: true, force: true });
});

const run = async (args: string[], cwd = project) => {
  const child = Bun.spawn([process.execPath, '--no-env-file', entry, ...args], {
    cwd,
    env: {
      HOME: home,
      PATH: '/usr/bin:/bin',
      XDG_CONFIG_HOME: join(home, '.config'),
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  return { code, stdout, stderr };
};

it('reports, installs, dry-runs, and removes selected skills in ~/.agents/skills', async () => {
  const initial = await run(['skill', 'status', '--json']);

  expect(initial.code).toBe(0);

  const report = SkillStatusReportSchema.parse(JSON.parse(initial.stdout));

  expect(report.folder).toBe('~/.agents/skills');
  expect(report.skills.map(({ name }) => name)).toEqual([
    'agent-desktop',
    'gh-stack',
    'merge-conflict',
    'pr-babysit',
    'pr-description',
    'visor-cli',
  ]);
  expect(report.skills.every(({ description }) => description.length > 0)).toBe(true);

  const dry = await run(['skill', 'setup', 'visor-cli', 'merge-conflict', '--dry-run', '--json']);

  expect(dry.code).toBe(0);
  expect(SkillActionReportSchema.parse(JSON.parse(dry.stdout)).results).toMatchObject([
    { name: 'merge-conflict', action: 'installed' },
    { name: 'visor-cli', action: 'installed' },
  ]);
  expect(existsSync(join(home, '.agents', 'skills', 'visor-cli'))).toBe(false);

  const installed = await run(['skill', 'setup', 'visor-cli', 'merge-conflict', '--json']);

  expect(installed.code).toBe(0);
  expect(
    existsSync(join(home, '.agents', 'skills', 'visor-cli', 'references', 'commands.md')),
  ).toBe(true);
  expect(existsSync(join(home, '.agents', 'skills', 'pr-babysit'))).toBe(false);

  const removed = await run(['skill', 'remove', 'visor-cli', '--json']);

  expect(removed.code).toBe(0);
  expect(SkillActionReportSchema.parse(JSON.parse(removed.stdout)).results).toMatchObject([
    { name: 'visor-cli', action: 'removed' },
  ]);
  expect(existsSync(join(home, '.agents', 'skills', 'visor-cli'))).toBe(false);
  expect(existsSync(join(home, '.agents', 'skills', 'merge-conflict'))).toBe(true);
});

it('leaves a copy a newer visor installed and says so', async () => {
  expect((await run(['skill', 'setup', 'pr-description'])).code).toBe(0);

  const skill = join(home, '.agents', 'skills', 'pr-description');
  const manifestFile = join(skill, SKILL_MANIFEST_FILE);
  const manifest = SkillManifestSchema.parse(JSON.parse(await readFile(manifestFile, 'utf8')));

  expect(manifest.bundleVersion).toBeGreaterThan(0);

  const newer = '---\nname: pr-description\ndescription: Newer.\n---\n';

  await writeFile(join(skill, 'SKILL.md'), newer);
  await writeFile(
    manifestFile,
    JSON.stringify({
      ...manifest,
      bundleVersion: (manifest.bundleVersion ?? 0) + 1,
      files: { 'SKILL.md': new Bun.CryptoHasher('sha256').update(newer).digest('hex') },
    }),
  );

  const status = await run(['skill', 'status', 'pr-description']);

  expect(status.stdout).toContain('current');
  expect(status.stdout).toContain('installed by a newer visor');

  const setup = await run(['skill', 'setup', 'pr-description', '--json']);

  expect(SkillActionReportSchema.parse(JSON.parse(setup.stdout)).results).toMatchObject([
    { name: 'pr-description', before: 'current', action: 'unchanged' },
  ]);
  expect(await readFile(join(skill, 'SKILL.md'), 'utf8')).toBe(newer);
});

it('supports --project, --dir, conflict exit codes, --force, and rejects combining --project and --dir', async () => {
  const both = await run(['skill', 'status', '--project', '--dir', home]);

  expect(both.code).toBe(1);
  expect(both.stderr).toContain('not both');

  const projectSetup = await run(['skill', 'setup', 'pr-description', '--project']);

  expect(projectSetup.code).toBe(0);
  expect(existsSync(join(project, '.agents', 'skills', 'pr-description', 'SKILL.md'))).toBe(true);

  const custom = join(home, 'custom-skills');

  await mkdir(join(custom, 'pr-description'), { recursive: true });
  await writeFile(join(custom, 'pr-description', 'SKILL.md'), 'custom\n');

  const conflict = await run(['skill', 'setup', 'pr-description', '--dir', custom, '--json']);

  expect(conflict.code).toBe(1);
  expect(SkillActionReportSchema.parse(JSON.parse(conflict.stdout)).results).toMatchObject([
    { name: 'pr-description', before: 'foreign', action: 'conflict' },
  ]);
  expect(await readFile(join(custom, 'pr-description', 'SKILL.md'), 'utf8')).toBe('custom\n');

  const forced = await run([
    'skill',
    'setup',
    'pr-description',
    '--dir',
    custom,
    '--force',
    '--json',
  ]);

  expect(forced.code).toBe(0);
  expect(await readFile(join(custom, 'pr-description', 'SKILL.md'), 'utf8')).toContain(
    'name: pr-description',
  );
});

it('prints a bundled skill file or lists its files with visor skill show', async () => {
  const list = await run(['skill', 'show', 'visor-cli', '--files']);

  expect(list.code).toBe(0);
  expect(list.stdout.trim().split('\n')).toEqual([
    'SKILL.md',
    'references/commands.md',
    'references/worktrees.md',
  ]);

  const body = await run(['skill', 'show', 'visor-cli']);

  expect(body.code).toBe(0);
  expect(body.stdout).toContain('name: visor-cli');

  const ref = await run(['skill', 'show', 'visor-cli', 'references/commands.md']);

  expect(ref.code).toBe(0);
  expect(ref.stdout).toContain('Managed commands');

  const missing = await run(['skill', 'show', 'visor-cli', 'references/missing.md']);

  expect(missing.code).toBe(1);
  expect(missing.stderr).toContain('Available:');
});
