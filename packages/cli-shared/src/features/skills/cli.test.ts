import { afterEach, beforeEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { SkillActionReportSchema } from '@visor/shared/skills/managed-skills';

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

const run = async (args: string[]) => {
  const child = Bun.spawn([process.execPath, '--no-env-file', entry, ...args], {
    cwd: project,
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

it('sets up skills in --project or --dir, and exits 1 on a conflict or when given both', async () => {
  const custom = join(home, 'custom-skills');

  await mkdir(join(custom, 'pr-description'), { recursive: true });
  await writeFile(join(custom, 'pr-description', 'SKILL.md'), 'custom\n');

  const [both, inProject, conflict] = await Promise.all([
    run(['skill', 'status', '--project', '--dir', home]),
    run(['skill', 'setup', 'pr-description', '--project', '--json']),
    run(['skill', 'setup', 'pr-description', '--dir', custom, '--json']),
  ]);

  expect(both.code).toBe(1);
  expect(both.stderr).toContain('not both');
  expect(inProject.code).toBe(0);
  expect(existsSync(join(project, '.agents', 'skills', 'pr-description', 'SKILL.md'))).toBe(true);
  expect(conflict.code).toBe(1);
  expect(SkillActionReportSchema.parse(JSON.parse(conflict.stdout)).results).toMatchObject([
    { name: 'pr-description', before: 'foreign', action: 'conflict' },
  ]);
  expect(await readFile(join(custom, 'pr-description', 'SKILL.md'), 'utf8')).toBe('custom\n');

  const forced = await run(['skill', 'setup', 'pr-description', '--dir', custom, '--force']);

  expect(forced.code).toBe(0);
  expect(await readFile(join(custom, 'pr-description', 'SKILL.md'), 'utf8')).toContain(
    'name: pr-description',
  );
});

it('dry-runs, installs and removes a skill in ~/.agents/skills by default', async () => {
  const skill = join(home, '.agents', 'skills', 'visor-cli');

  const dry = await run(['skill', 'setup', 'visor-cli', '--dry-run', '--json']);

  expect(dry.code).toBe(0);
  expect(SkillActionReportSchema.parse(JSON.parse(dry.stdout)).results).toMatchObject([
    { name: 'visor-cli', action: 'installed' },
  ]);
  expect(existsSync(skill)).toBe(false);

  expect((await run(['skill', 'setup', 'visor-cli'])).code).toBe(0);
  expect(existsSync(join(skill, 'SKILL.md'))).toBe(true);

  const removed = await run(['skill', 'remove', 'visor-cli', '--json']);

  expect(removed.code).toBe(0);
  expect(SkillActionReportSchema.parse(JSON.parse(removed.stdout)).results).toMatchObject([
    { name: 'visor-cli', action: 'removed' },
  ]);
  expect(existsSync(skill)).toBe(false);
});

it('shows a bundled skill file or lists its files, naming what exists when one is missing', async () => {
  const [list, missing] = await Promise.all([
    run(['skill', 'show', 'visor-cli', '--files']),
    run(['skill', 'show', 'visor-cli', 'references/missing.md']),
  ]);

  expect(list.code).toBe(0);
  expect(list.stdout.trim().split('\n')).toContain('SKILL.md');
  expect(missing.code).toBe(1);
  expect(missing.stderr).toContain('Available:');
});
