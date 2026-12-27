import { constants } from 'node:fs';
import { access, lstat, mkdir, readlink, realpath, symlink, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';

import { readRepositorySkills } from '@visor/cli-shared/features/skills/bundled';
import { isMissing } from '@visor/shared/fs-errors';
import { CLI_SKILL } from '@visor/shared/skills/managed-skills';
import type { SkillAction } from '@visor/shared/skills/managed-skills';
import { removeSkills, setupSkills } from '@visor/shared/skills/managed-skills.node';

// Bun normalizes realpath's input before resolving symlinks, so resolve each component first.
const canonicalPath = async (path: string): Promise<string | undefined> => {
  const root = parse(path).root;
  let canonical = root;
  let absent = false;

  for (const component of path.slice(root.length).split(sep)) {
    if (!component || component === '.') continue;

    if (component === '..') {
      if (absent) return undefined;

      canonical = dirname(canonical);
      continue;
    }

    const next = join(canonical, component);

    try {
      canonical = await realpath(next);
      absent = false;
    } catch (error) {
      if (!isMissing(error)) throw error;

      const entry = await lstat(next).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
      });

      if (entry?.isSymbolicLink()) return undefined;

      canonical = next;
      absent = true;
    }
  }

  return canonical;
};

const requireBinary = async (binary: string) => {
  try {
    await access(binary, constants.X_OK);

    if (!(await lstat(binary)).isFile()) throw new Error('Not a binary file.');
  } catch {
    throw new Error(`Missing executable ${binary}. Run bun run cli:build first.`);
  }
};

const linkOwnership = async (link: string, binary: string) => {
  const entry = await lstat(link).catch((error: unknown) => {
    if (!isMissing(error)) throw error;
  });

  if (!entry) return 'missing';

  if (!entry.isSymbolicLink()) return 'foreign';

  const rawTarget = await readlink(link);

  // Keep symlink/.. traversal intact until the filesystem resolves the symlink component.
  const target = isAbsolute(rawTarget)
    ? rawTarget
    : `${await realpath(dirname(link))}${sep}${rawTarget}`;

  const canonicalTarget = await canonicalPath(target);

  return canonicalTarget !== undefined && canonicalTarget === (await canonicalPath(binary))
    ? 'owned'
    : 'foreign';
};

const SKILL_RESULTS: Partial<Record<SkillAction, string>> = {
  installed: 'Added',
  updated: 'Updated',
  removed: 'Removed',
};

const manageCliSkill = async (mutate: typeof setupSkills, directory: string) => {
  const skill = `the ${CLI_SKILL} skill in ${directory}`;

  try {
    const { results } = await mutate(directory, readRepositorySkills(), { names: [CLI_SKILL] });
    const [result] = results;

    if (result?.action === 'error' || result?.before === 'unreadable') {
      throw new Error(result.reason);
    }

    return `${(result && SKILL_RESULTS[result.action]) ?? 'Left alone'} ${skill}.`;
  } catch (error) {
    return `Couldn't change ${skill}: ${error instanceof Error ? error.message : String(error)}`;
  }
};

export const manageCliLink = async (
  args: string[],
  repo = resolve(import.meta.dir, '../../..'),
  bin = process.env.BIN_DIR || join(homedir(), '.local/bin'),
  skills = join(homedir(), '.agents/skills'),
) => {
  const [action] = args;

  if (args.length !== 1 || (action !== 'install' && action !== 'uninstall')) {
    throw new Error('Usage: bun run cli:install|cli:uninstall');
  }

  const binary = resolve(repo, 'apps/cli/dist/visor');
  const link = resolve(bin, 'visor');

  if (action === 'install') await requireBinary(binary);

  const ownership = await linkOwnership(link, binary);

  if (ownership !== 'missing') {
    if (ownership === 'foreign') {
      if (action === 'install') {
        throw new Error(`Refusing to overwrite ${link}: not this checkout's link.`);
      }

      return `Left ${link} untouched: not this checkout's link.`;
    }

    if (action === 'uninstall') {
      await unlink(link);

      return `Removed ${link}.\n${await manageCliSkill(removeSkills, skills)}`;
    }

    return `Already installed ${link}.\n${await manageCliSkill(setupSkills, skills)}`;
  }

  if (action === 'uninstall') return `Not installed: ${link}.`;

  await mkdir(dirname(link), { recursive: true });
  await symlink(binary, link);

  return `Installed ${link}. Add ${dirname(link)} to your shell PATH.\n${await manageCliSkill(setupSkills, skills)}`;
};
