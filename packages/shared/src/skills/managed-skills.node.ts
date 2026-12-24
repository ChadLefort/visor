import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { isMissing } from '../fs-errors';
import { abbreviateHome, contains } from '../profile/paths.node';
import {
  hasSlashOnly,
  isSafeSkillFilePath,
  SKILL_MANIFEST_FILE,
  SKILL_MANIFEST_VERSION,
  SKILL_NAME_PATTERN,
  skillFrontMatter,
  SkillManifestSchema,
  stripSlashOnly,
  withSlashOnly,
} from './managed-skills';
import type {
  SkillActionItem,
  SkillActionReport,
  SkillBundle,
  SkillCliIdentity,
  SkillManifest,
  SkillOrigin,
  SkillStatusItem,
  SkillStatusReport,
} from './managed-skills';

const SKIPPED_ENTRIES = new Set(['.git', 'node_modules', '.DS_Store', SKILL_MANIFEST_FILE]);

const DEFAULT_CLI: SkillCliIdentity = { id: 'default' };

const hashText = (file: string, content: string) => {
  const normalized = file === 'SKILL.md' ? stripSlashOnly(content) : content;

  return createHash('sha256').update(normalized, 'utf8').digest('hex');
};

const bundleHashes = (files: Readonly<Record<string, string>>) => {
  const hashes: Record<string, string> = {};

  for (const file of Object.keys(files).sort()) {
    if (!isSafeSkillFilePath(file)) {
      throw new Error(`Invalid skill file path: ${file}`);
    }

    hashes[file] = hashText(file, files[file] ?? '');
  }

  return hashes;
};

const hashesMatch = (
  left: Readonly<Record<string, string>>,
  right: Readonly<Record<string, string>>,
) => {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();

  if (leftKeys.length !== rightKeys.length) return false;

  return leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key]);
};

const validateBundle = (bundle: SkillBundle) => {
  if (!SKILL_NAME_PATTERN.test(bundle.name)) {
    throw new Error(`Invalid skill name: ${bundle.name}`);
  }

  if (typeof bundle.files['SKILL.md'] !== 'string') {
    throw new Error(`Skill ${bundle.name} is missing SKILL.md.`);
  }

  for (const file of Object.keys(bundle.files)) {
    if (!isSafeSkillFilePath(file)) {
      throw new Error(`Skill ${bundle.name} has an invalid file path: ${file}`);
    }
  }
};

const byCodePoint = (first: string, second: string) =>
  first < second ? -1 : first > second ? 1 : 0;

const walkSkillFilesSync = (root: string, prefix = '', files: Record<string, string> = {}) => {
  for (const entry of readdirSync(root, { withFileTypes: true }).sort((first, second) =>
    byCodePoint(first.name, second.name),
  )) {
    if (SKIPPED_ENTRIES.has(entry.name)) continue;

    const full = join(root, entry.name);
    const key = prefix ? `${prefix}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      walkSkillFilesSync(full, key, files);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      files[key] = readFileSync(full, 'utf8');
    }
  }

  return files;
};

export const readSkillDirectory = (
  root: string,
  names?: readonly string[],
  origin: SkillOrigin = 'visor',
): SkillBundle[] => {
  if (!existsSync(root)) return [];

  const targets =
    names ??
    readdirSync(root, { withFileTypes: true })
      .filter(
        (entry) =>
          (entry.isDirectory() || entry.isSymbolicLink()) && SKILL_NAME_PATTERN.test(entry.name),
      )
      .map((entry) => entry.name)
      .filter((name) => existsSync(join(root, name, 'SKILL.md')));

  return [...targets]
    .sort((first, second) => first.localeCompare(second))
    .map((name) => {
      const source = join(root, name);

      if (!SKILL_NAME_PATTERN.test(name) || !existsSync(join(source, 'SKILL.md'))) {
        throw new Error(`${name} is not a skill in ${root}.`);
      }

      return { name, origin, files: walkSkillFilesSync(source) };
    });
};

const hasReadableSkillFile = async (directory: string) => {
  try {
    const info = await stat(join(directory, 'SKILL.md'));

    return info.isFile();
  } catch {
    return false;
  }
};

const readSlashOnlyFlag = async (directory: string) => {
  try {
    const info = await lstat(directory);

    if (info.isSymbolicLink() || !info.isDirectory()) return false;

    const text = await readFile(join(directory, 'SKILL.md'), 'utf8');

    return hasSlashOnly(text);
  } catch {
    return false;
  }
};

type WalkResult = { kind: 'ok'; hashes: Record<string, string> } | { kind: 'modified' };

const hashInstalledFiles = async (root: string, prefix = ''): Promise<WalkResult> => {
  const entries = await readdir(root, { withFileTypes: true });
  const hashes: Record<string, string> = {};

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === '.DS_Store' || (prefix === '' && entry.name === SKILL_MANIFEST_FILE)) {
      continue;
    }

    const full = join(root, entry.name);
    const key = prefix ? `${prefix}/${entry.name}` : entry.name;

    if (entry.isSymbolicLink()) return { kind: 'modified' };

    if (entry.isDirectory()) {
      const nested = await hashInstalledFiles(full, key);

      if (nested.kind === 'modified') return nested;

      Object.assign(hashes, nested.hashes);
      continue;
    }

    if (!entry.isFile()) return { kind: 'modified' };

    hashes[key] = hashText(key, await readFile(full, 'utf8'));
  }

  return { kind: 'ok', hashes };
};

const readManifest = async (
  target: string,
  expectedName: string,
): Promise<
  | { kind: 'missing' }
  | { kind: 'valid'; manifest: SkillManifest }
  | { kind: 'invalid'; error: string }
> => {
  const file = join(target, SKILL_MANIFEST_FILE);

  try {
    const info = await lstat(file);

    if (!info.isFile()) return { kind: 'invalid', error: `${SKILL_MANIFEST_FILE} is not a file.` };

    const parsed = SkillManifestSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));

    if (!parsed.success || parsed.data.name !== expectedName) {
      return { kind: 'invalid', error: `Invalid ${SKILL_MANIFEST_FILE} manifest.` };
    }

    return { kind: 'valid', manifest: parsed.data };
  } catch (error) {
    if (isMissing(error)) return { kind: 'missing' };

    return {
      kind: 'invalid',
      error: error instanceof Error ? error.message : `Could not read ${SKILL_MANIFEST_FILE}.`,
    };
  }
};

// oxlint-disable-next-line visor/comments -- pi parses skill front matter as YAML
// Read as YAML, as pi reads it, so the description listed is the one agents see. Front matter pi
// can't read either has none.
const parseSkillDescription = (markdown: string) => {
  const fields = skillFrontMatter(markdown);

  if (!fields) return '';

  try {
    const parsed: unknown = Bun.YAML.parse(fields);

    const description =
      typeof parsed === 'object' && parsed !== null && 'description' in parsed
        ? parsed.description
        : undefined;

    return typeof description === 'string' ? description.trim() : '';
  } catch {
    return '';
  }
};

const baseStatus = (directory: string, bundle: SkillBundle) => ({
  name: bundle.name,
  description: parseSkillDescription(bundle.files['SKILL.md'] ?? ''),
  origin: bundle.origin ?? 'visor',
  files: Object.keys(bundle.files).sort(),
  path: join(directory, bundle.name),
});

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Could not read skill.';

const inspectLinked = async (
  item: ReturnType<typeof baseStatus>,
  home: string,
): Promise<SkillStatusItem> => {
  const { path: target } = item;

  try {
    const raw = await readlink(target);
    const targetInfo = await stat(target).catch(() => undefined);

    const resolved = targetInfo
      ? await realpath(target).catch(() => resolve(dirname(target), raw))
      : resolve(dirname(target), raw);

    const canonicalHome = targetInfo ? await realpath(home).catch(() => home) : home;

    const linkTarget = contains(home, resolved)
      ? abbreviateHome(resolved, home)
      : abbreviateHome(resolved, canonicalHome);

    if (!targetInfo?.isDirectory() || !(await hasReadableSkillFile(target))) {
      return {
        ...item,
        status: 'unreadable',
        installed: false,
        linkTarget,
        error: 'Broken symlink or missing SKILL.md.',
      };
    }

    return { ...item, status: 'linked', installed: true, linkTarget };
  } catch (error) {
    return { ...item, status: 'unreadable', installed: false, error: errorText(error) };
  }
};

const inspectSkill = async (
  directory: string,
  bundle: SkillBundle,
  home = homedir(),
): Promise<SkillStatusItem> => {
  validateBundle(bundle);

  const item = baseStatus(directory, bundle);
  const { path: target } = item;

  let entry;

  try {
    entry = await lstat(target);
  } catch (error) {
    if (isMissing(error)) return { ...item, status: 'missing', installed: false };

    return { ...item, status: 'unreadable', installed: false, error: errorText(error) };
  }

  if (entry.isSymbolicLink()) {
    return inspectLinked(item, home);
  }

  if (!entry.isDirectory()) return { ...item, status: 'foreign', installed: false };

  const [hasSkill, manifest] = await Promise.all([
    hasReadableSkillFile(target),
    readManifest(target, bundle.name),
  ]);

  if (manifest.kind === 'missing') return { ...item, status: 'foreign', installed: hasSkill };

  if (manifest.kind === 'invalid') {
    return { ...item, status: 'unreadable', installed: hasSkill, error: manifest.error };
  }

  try {
    const walked = await hashInstalledFiles(target);

    if (walked.kind === 'modified') return { ...item, status: 'modified', installed: hasSkill };

    const expected = bundleHashes(bundle.files);

    if (hashesMatch(walked.hashes, expected)) {
      return { ...item, status: 'current', installed: true };
    }

    if (hashesMatch(walked.hashes, manifest.manifest.files)) {
      return (manifest.manifest.bundleVersion ?? 0) > (bundle.version ?? 0)
        ? { ...item, status: 'current', installed: true, installedNewer: true }
        : { ...item, status: 'outdated', installed: true };
    }

    return { ...item, status: 'modified', installed: hasSkill };
  } catch (error) {
    return { ...item, status: 'unreadable', installed: hasSkill, error: errorText(error) };
  }
};

const selectBundles = (bundles: readonly SkillBundle[], names?: readonly string[]) => {
  if (!names?.length) return [...bundles];

  const byName = new Map(bundles.map((bundle) => [bundle.name, bundle]));
  const unknown = [...new Set(names)].filter((name) => !byName.has(name));

  if (unknown.length > 0) {
    const available = bundles.map((bundle) => bundle.name).join(', ');

    throw new Error(
      `Unknown skill${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}. Available: ${available || 'none'}.`,
    );
  }

  const wanted = new Set(names);

  return bundles.filter((bundle) => wanted.has(bundle.name));
};

export type InspectSkillsOptions = {
  names?: readonly string[];
  cli?: SkillCliIdentity;
  home?: string;
};

export const inspectSkills = async (
  directory: string,
  bundles: readonly SkillBundle[],
  options: InspectSkillsOptions = {},
): Promise<SkillStatusReport> => {
  const home = options.home ?? homedir();
  const selected = selectBundles(bundles, options.names);
  const skills = await Promise.all(selected.map((bundle) => inspectSkill(directory, bundle, home)));

  return {
    directory,
    folder: abbreviateHome(directory, home),
    cli: options.cli ?? DEFAULT_CLI,
    skills,
  };
};

const stageSkill = async (
  staging: string,
  bundle: SkillBundle,
  cliId: string,
  preserveSlashOnly: boolean,
) => {
  await mkdir(staging, { recursive: true });

  for (const [file, raw] of Object.entries(bundle.files)) {
    const content =
      file === 'SKILL.md' && preserveSlashOnly && !hasSlashOnly(raw)
        ? (withSlashOnly(raw, true) ?? raw)
        : raw;

    const destination = join(staging, file);

    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, content, 'utf8');
  }

  const manifest: SkillManifest = {
    version: SKILL_MANIFEST_VERSION,
    name: bundle.name,
    cli: cliId,
    ...(bundle.version === undefined ? {} : { bundleVersion: bundle.version }),
    files: bundleHashes(bundle.files),
  };

  await writeFile(join(staging, SKILL_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
};

const writeManagedSkill = async (
  directory: string,
  bundle: SkillBundle,
  cliId: string,
  preserveSlashOnly: boolean,
) => {
  await mkdir(directory, { recursive: true });

  const target = join(directory, bundle.name);
  const token = `${process.pid}-${randomUUID()}`;
  const staging = join(directory, `.visor-skill-staging-${token}`);
  const backup = join(directory, `.visor-skill-backup-${token}`);

  try {
    await stageSkill(staging, bundle, cliId, preserveSlashOnly);

    const existing = await lstat(target).catch(() => undefined);

    if (!existing) {
      await rename(staging, target);

      return;
    }

    if (existing.isSymbolicLink()) {
      await unlink(target);
      await rename(staging, target);

      return;
    }

    await rename(target, backup);

    try {
      await rename(staging, target);
    } catch (error) {
      await rename(backup, target).catch(() => undefined);

      throw error;
    }

    await rm(backup, { recursive: true, force: true });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
};

export type MutateSkillsOptions = {
  names?: readonly string[];
  force?: boolean;
  dryRun?: boolean;
  cli?: SkillCliIdentity;
  home?: string;
};

type PlannedSkillStep = {
  action: SkillActionItem['action'];
  apply: boolean;
  reason?: string;
};

const runSkillMutation = async (
  directory: string,
  bundles: readonly SkillBundle[],
  options: MutateSkillsOptions,
  planFor: (current: SkillStatusItem, force: boolean) => PlannedSkillStep,
  execute: (bundle: SkillBundle, before: SkillStatusItem, cliId: string) => Promise<void>,
): Promise<SkillActionReport> => {
  const home = options.home ?? homedir();
  const cli = options.cli ?? DEFAULT_CLI;
  const force = Boolean(options.force);
  const dryRun = Boolean(options.dryRun);
  const selected = selectBundles(bundles, options.names);
  const results: SkillActionItem[] = [];

  for (const bundle of selected) {
    const before = await inspectSkill(directory, bundle, home);
    const plan = planFor(before, force);

    const base: Omit<SkillActionItem, 'action' | 'reason'> = {
      name: bundle.name,
      origin: before.origin,
      before: before.status,
      path: before.path,
      ...(before.linkTarget ? { linkTarget: before.linkTarget } : {}),
    };

    if (!plan.apply || dryRun) {
      results.push({
        ...base,
        action: plan.action,
        ...(plan.reason ? { reason: plan.reason } : {}),
      });
      continue;
    }

    try {
      await execute(bundle, before, cli.id);
      results.push({ ...base, action: plan.action });
    } catch (error) {
      results.push({ ...base, action: 'error', reason: errorText(error) });
    }
  }

  const after = await inspectSkills(directory, bundles, { cli, home });

  return {
    directory: after.directory,
    folder: after.folder,
    cli: after.cli,
    dryRun,
    results,
    skills: after.skills,
  };
};

const planSetupAction = (current: SkillStatusItem, force: boolean): PlannedSkillStep => {
  switch (current.status) {
    case 'missing':
      return { action: 'installed', apply: true };
    case 'outdated':
      return { action: 'updated', apply: true };
    case 'current':
      if (!current.installedNewer) return { action: 'unchanged', apply: false };

      return force
        ? { action: 'updated', apply: true }
        : {
            action: 'unchanged',
            apply: false,
            reason: 'A newer visor installed this copy; pass --force to replace it.',
          };
    case 'linked':
      return force
        ? { action: 'replaced', apply: true }
        : {
            action: 'unchanged',
            apply: false,
            reason: 'Symlink left alone; pass --force to replace.',
          };
    case 'modified':
      return force
        ? { action: 'updated', apply: true }
        : {
            action: 'conflict',
            apply: false,
            reason: 'Edited since install; pass --force to replace.',
          };
    case 'foreign':
      return force
        ? { action: 'replaced', apply: true }
        : {
            action: 'conflict',
            apply: false,
            reason: 'Already exists and was not installed by Visor; pass --force to replace.',
          };
    case 'unreadable':
      return force
        ? { action: 'replaced', apply: true }
        : {
            action: 'conflict',
            apply: false,
            reason: current.error ?? 'Could not read existing entry; pass --force to replace.',
          };
  }
};

export const setupSkills = (
  directory: string,
  bundles: readonly SkillBundle[],
  options: MutateSkillsOptions = {},
): Promise<SkillActionReport> =>
  runSkillMutation(directory, bundles, options, planSetupAction, async (bundle, before, cliId) => {
    const keepSlashOnly = await readSlashOnlyFlag(before.path);

    await writeManagedSkill(directory, bundle, cliId, keepSlashOnly);
  });

const planRemoveAction = (current: SkillStatusItem, force: boolean): PlannedSkillStep => {
  switch (current.status) {
    case 'missing':
      return { action: 'unchanged', apply: false };
    case 'current':
    case 'outdated':
      return { action: 'removed', apply: true };
    case 'modified':
      return force
        ? { action: 'removed', apply: true }
        : {
            action: 'conflict',
            apply: false,
            reason: 'Edited since install; pass --force to remove.',
          };
    case 'linked':
      return { action: 'skipped', apply: false, reason: 'Symlink was not installed by Visor.' };
    case 'foreign':
      return { action: 'skipped', apply: false, reason: 'Not installed by Visor.' };
    case 'unreadable':
      return {
        action: 'skipped',
        apply: false,
        reason: current.error ?? 'Not a readable Visor-installed skill.',
      };
  }
};

export const removeSkills = (
  directory: string,
  bundles: readonly SkillBundle[],
  options: MutateSkillsOptions = {},
): Promise<SkillActionReport> =>
  runSkillMutation(directory, bundles, options, planRemoveAction, async (_bundle, before) => {
    await rm(before.path, { recursive: true, force: false });
  });
