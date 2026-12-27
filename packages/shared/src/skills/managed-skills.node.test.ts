import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mergeSkillBundles, SKILL_MANIFEST_FILE, withSlashOnly } from './managed-skills';
import type { SkillBundle } from './managed-skills';
import {
  inspectSkills,
  readSkillDirectory,
  removeSkills,
  setupSkills,
} from './managed-skills.node';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const tempDir = async (prefix = 'visor-managed-skills-') => {
  const root = await mkdtemp(join(tmpdir(), prefix));

  roots.push(root);

  return root;
};

const skill = (
  name: string,
  body = `# ${name}\n`,
  description = `Use ${name}.`,
  extra: Record<string, string> = {},
): SkillBundle => ({
  name,
  files: {
    'SKILL.md': `---\nname: ${name}\ndescription: "${description}"\n---\n\n${body}`,
    ...extra,
  },
});

const statusOf = async (directory: string, bundle: SkillBundle, home?: string) => {
  const [status] = (await inspectSkills(directory, [bundle], { home })).skills;

  if (!status) throw new Error(`No status for ${bundle.name}`);

  return status;
};

test('installs, reports current, updates outdated, and removes managed skills cleanly', async () => {
  const home = await tempDir();
  const dir = join(home, '.agents', 'skills');
  const v1 = [skill('alpha', '# Alpha v1\n', 'Alpha tool.', { 'references/ref.md': 'v1\n' })];

  const initial = await inspectSkills(dir, v1, { home });

  expect(initial.folder).toBe('~/.agents/skills');
  expect(initial.skills).toMatchObject([
    { name: 'alpha', description: 'Alpha tool.', status: 'missing', installed: false },
  ]);

  const installed = await setupSkills(dir, v1, { home });

  expect(installed.results).toMatchObject([
    { name: 'alpha', before: 'missing', action: 'installed' },
  ]);
  expect(installed.skills[0]).toMatchObject({ status: 'current', installed: true });
  expect(await readFile(join(dir, 'alpha', 'references', 'ref.md'), 'utf8')).toBe('v1\n');
  expect(existsSync(join(dir, 'alpha', SKILL_MANIFEST_FILE))).toBe(true);

  const repeat = await setupSkills(dir, v1, { home });

  expect(repeat.results).toMatchObject([{ name: 'alpha', before: 'current', action: 'unchanged' }]);

  const v2 = [skill('alpha', '# Alpha v2\n', 'Alpha tool.', { 'references/next.md': 'v2\n' })];

  expect((await statusOf(dir, v2[0], home)).status).toBe('outdated');

  const updated = await setupSkills(dir, v2, { home });

  expect(updated.results).toMatchObject([{ name: 'alpha', before: 'outdated', action: 'updated' }]);
  expect(existsSync(join(dir, 'alpha', 'references', 'ref.md'))).toBe(false);
  expect(await readFile(join(dir, 'alpha', 'references', 'next.md'), 'utf8')).toBe('v2\n');

  const removed = await removeSkills(dir, v2, { home });

  expect(removed.results).toMatchObject([{ name: 'alpha', before: 'current', action: 'removed' }]);
  expect(existsSync(join(dir, 'alpha'))).toBe(false);

  const removeAgain = await removeSkills(dir, v2, { home });

  expect(removeAgain.results).toMatchObject([
    { name: 'alpha', before: 'missing', action: 'unchanged' },
  ]);
});

test('sets up and removes only the skills it names', async () => {
  const dir = await tempDir();
  const bundles = [skill('alpha'), skill('beta'), skill('gamma')];

  const installed = await setupSkills(dir, bundles, { names: ['gamma', 'alpha'] });

  expect(installed.results.map(({ name, action }) => [name, action])).toEqual([
    ['alpha', 'installed'],
    ['gamma', 'installed'],
  ]);
  expect(existsSync(join(dir, 'beta'))).toBe(false);

  const removed = await removeSkills(dir, bundles, { names: ['alpha'] });

  expect(removed.results.map(({ name, action }) => [name, action])).toEqual([['alpha', 'removed']]);
  expect(existsSync(join(dir, 'alpha'))).toBe(false);
  expect(existsSync(join(dir, 'gamma', 'SKILL.md'))).toBe(true);
});

test('ignores and preserves disable-model-invocation across status and updates', async () => {
  const dir = await tempDir();
  const v1 = skill('alpha', '# v1\n');
  const v2 = skill('alpha', '# v2\n');

  await setupSkills(dir, [v1]);

  const file = join(dir, 'alpha', 'SKILL.md');
  const toggled = withSlashOnly(await readFile(file, 'utf8'), true)!;

  await writeFile(file, toggled, 'utf8');

  expect((await statusOf(dir, v1)).status).toBe('current');
  expect((await statusOf(dir, v2)).status).toBe('outdated');

  await setupSkills(dir, [v2]);

  const after = await readFile(file, 'utf8');

  expect(after).toContain('# v2');
  expect(after).toContain('disable-model-invocation: true');
  expect((await statusOf(dir, v2)).status).toBe('current');
});

test('compares bundle versions so an older visor never downgrades a newer install', async () => {
  const dir = await tempDir();
  const older = { ...skill('alpha', '# older\n'), version: 100 };
  const newer = { ...skill('alpha', '# newer\n'), version: 200 };

  await setupSkills(dir, [newer]);

  const manifest = JSON.parse(await readFile(join(dir, 'alpha', SKILL_MANIFEST_FILE), 'utf8'));

  expect(manifest).toMatchObject({ bundleVersion: 200 });
  expect(await statusOf(dir, older)).toMatchObject({
    status: 'current',
    installed: true,
    installedNewer: true,
  });

  const kept = await setupSkills(dir, [older]);

  expect(kept.results).toMatchObject([
    { before: 'current', action: 'unchanged', reason: expect.stringContaining('newer visor') },
  ]);
  expect(await readFile(join(dir, 'alpha', 'SKILL.md'), 'utf8')).toContain('# newer');
  expect((await statusOf(dir, newer)).status).toBe('current');

  const forced = await setupSkills(dir, [older], { force: true });

  expect(forced.results).toMatchObject([{ action: 'updated' }]);
  expect(await statusOf(dir, newer)).toMatchObject({ status: 'outdated' });
  expect((await statusOf(dir, newer)).installedNewer).toBeUndefined();
});

test('reads a manifest without a bundle version as older than any versioned bundle', async () => {
  const dir = await tempDir();
  const legacy = skill('alpha', '# legacy\n');

  await setupSkills(dir, [legacy]);

  const manifest = JSON.parse(await readFile(join(dir, 'alpha', SKILL_MANIFEST_FILE), 'utf8'));

  expect(manifest.bundleVersion).toBeUndefined();
  expect((await statusOf(dir, { ...skill('alpha', '# next\n'), version: 1 })).status).toBe(
    'outdated',
  );
});

test('protects edited and foreign skills unless --force is passed', async () => {
  const dir = await tempDir();
  const bundles = [skill('edited'), skill('foreign-skill'), skill('stray-dir')];

  await setupSkills(dir, [bundles[0]]);
  await writeFile(join(dir, 'edited', 'extra.md'), 'owner notes\n');

  await mkdir(join(dir, 'foreign-skill'), { recursive: true });
  await writeFile(
    join(dir, 'foreign-skill', 'SKILL.md'),
    '---\nname: foreign-skill\ndescription: Mine.\n---\n',
  );
  await mkdir(join(dir, 'stray-dir'), { recursive: true });

  const status = await inspectSkills(dir, bundles);

  expect(
    status.skills.map(({ name, status: state, installed }) => [name, state, installed]),
  ).toEqual([
    ['edited', 'modified', true],
    ['foreign-skill', 'foreign', true],
    ['stray-dir', 'foreign', false],
  ]);

  const guarded = await setupSkills(dir, bundles);

  expect(guarded.results.map(({ action }) => action)).toEqual(['conflict', 'conflict', 'conflict']);

  const removeGuarded = await removeSkills(dir, bundles);

  expect(removeGuarded.results.map(({ action }) => action)).toEqual([
    'conflict',
    'skipped',
    'skipped',
  ]);
  expect(existsSync(join(dir, 'foreign-skill', 'SKILL.md'))).toBe(true);

  const forced = await setupSkills(dir, bundles, { force: true });

  expect(forced.results.map(({ action }) => action)).toEqual(['updated', 'replaced', 'replaced']);
  expect(existsSync(join(dir, 'edited', 'extra.md'))).toBe(false);
});

test('reports symlinks as linked, leaves them alone by default, and never modifies target on --force', async () => {
  const home = await tempDir();
  const checkoutSkill = join(home, 'repo', 'skills', 'alpha');
  const dir = join(home, '.agents', 'skills');

  await mkdir(checkoutSkill, { recursive: true });
  await writeFile(
    join(checkoutSkill, 'SKILL.md'),
    '---\nname: alpha\ndescription: Checkout.\n---\n\n# live\n',
  );
  await mkdir(dir, { recursive: true });
  await symlink(checkoutSkill, join(dir, 'alpha'));

  const bundle = skill('alpha', '# bundled\n');
  const inspected = await statusOf(dir, bundle, home);

  expect(inspected).toMatchObject({
    status: 'linked',
    installed: true,
    linkTarget: '~/repo/skills/alpha',
  });

  const safe = await setupSkills(dir, [bundle], { home });

  expect(safe.results).toMatchObject([{ name: 'alpha', action: 'unchanged' }]);
  expect((await lstat(join(dir, 'alpha'))).isSymbolicLink()).toBe(true);

  const removed = await removeSkills(dir, [bundle], { home });

  expect(removed.results).toMatchObject([{ name: 'alpha', action: 'skipped' }]);
  expect((await lstat(join(dir, 'alpha'))).isSymbolicLink()).toBe(true);

  const replaced = await setupSkills(dir, [bundle], { home, force: true });

  expect(replaced.results).toMatchObject([{ name: 'alpha', action: 'replaced' }]);
  expect((await lstat(join(dir, 'alpha'))).isSymbolicLink()).toBe(false);
  expect(await readFile(join(checkoutSkill, 'SKILL.md'), 'utf8')).toContain('# live');
  expect(await readFile(join(dir, 'alpha', 'SKILL.md'), 'utf8')).toContain('# bundled');
});

test('resolves relative skill symlinks through a symlinked skills directory', async () => {
  const home = await tempDir();
  const stowed = join(home, 'dotfiles', 'agents', '.agents', 'skills');
  const checkoutSkill = join(home, 'dev', 'repo', 'skills', 'alpha');
  const dir = join(home, '.agents', 'skills');

  await mkdir(stowed, { recursive: true });
  await mkdir(checkoutSkill, { recursive: true });
  await mkdir(join(home, '.agents'), { recursive: true });
  await writeFile(join(checkoutSkill, 'SKILL.md'), '---\nname: alpha\ndescription: Live.\n---\n');
  await symlink('../../../../dev/repo/skills/alpha', join(stowed, 'alpha'));
  await symlink(stowed, dir);

  expect(await statusOf(dir, skill('alpha'), home)).toMatchObject({
    status: 'linked',
    installed: true,
    linkTarget: '~/dev/repo/skills/alpha',
  });
});

test('counts a link that leads nowhere as installed, says where it ends, and leaves it alone', async () => {
  const home = await tempDir();
  const stowed = join(home, 'dotfiles', 'skills');
  const dir = join(home, '.agents', 'skills');

  await mkdir(stowed, { recursive: true });
  await mkdir(dir, { recursive: true });
  await symlink('../../dev/repo/skills/alpha', join(stowed, 'alpha'));
  await symlink(join(stowed, 'alpha'), join(dir, 'alpha'));

  expect(await statusOf(dir, skill('alpha'), home)).toMatchObject({
    status: 'linked',
    installed: true,
    linkTarget: '~/dev/repo/skills/alpha',
    error: "Linked to ~/dev/repo/skills/alpha, where there's no skill.",
  });

  const setup = await setupSkills(dir, [skill('alpha')], { home });

  expect(setup.results).toMatchObject([{ name: 'alpha', action: 'unchanged' }]);
  expect((await lstat(join(dir, 'alpha'))).isSymbolicLink()).toBe(true);
});

test('flags corrupt manifests as unreadable, and supports dry-run', async () => {
  const dir = await tempDir();
  const corrupt = skill('corrupt');

  await mkdir(join(dir, 'corrupt'), { recursive: true });
  await writeFile(join(dir, 'corrupt', SKILL_MANIFEST_FILE), '{not-json');

  expect((await statusOf(dir, corrupt)).status).toBe('unreadable');

  const dry = await setupSkills(dir, [skill('fresh')], { dryRun: true });

  expect(dry.dryRun).toBe(true);
  expect(dry.results).toMatchObject([{ name: 'fresh', action: 'installed' }]);
  expect(existsSync(join(dir, 'fresh'))).toBe(false);

  await expect(setupSkills(dir, [corrupt], { names: ['nope'] })).rejects.toThrow(
    'Unknown skill: nope',
  );
});

test('reads skill directories, parses quoted and block descriptions, and merges external CLI skills', async () => {
  const root = await tempDir();

  await mkdir(join(root, 'a', 'references'), { recursive: true });
  await writeFile(
    join(root, 'a', 'SKILL.md'),
    "---\nname: a\ndescription: 'It''s quoted.'\n---\n\n# a\n",
  );
  await writeFile(join(root, 'a', 'references', 'doc.md'), 'doc\n');
  await writeFile(join(root, 'a', '.DS_Store'), 'junk');

  const read = readSkillDirectory(root);

  expect(read).toHaveLength(1);
  expect(Object.keys(read[0].files)).toEqual(['SKILL.md', 'references/doc.md']);
  expect((await statusOf(root, read[0])).description).toBe("It's quoted.");

  const folded = {
    name: 'b',
    files: { 'SKILL.md': '---\nname: b\ndescription: >\n  First line\n  second line.\n---\n' },
  };

  expect((await statusOf(root, folded)).description).toBe('First line second line.');

  const merged = mergeSkillBundles(read, [skill('z-private')]);

  expect(merged.map(({ name, origin }) => [name, origin])).toEqual([
    ['a', 'visor'],
    ['z-private', 'cli'],
  ]);
});
