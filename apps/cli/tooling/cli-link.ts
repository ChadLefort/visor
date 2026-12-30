import { constants } from 'node:fs';
import { access, lstat, mkdir, readlink, realpath, symlink, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { readRepositorySkills } from '@visor/cli-shared/features/skills/bundled';
import { isMissing } from '@visor/shared/fs-errors';
import { CLI_SKILL } from '@visor/shared/skills/managed-skills';
import type { SkillAction } from '@visor/shared/skills/managed-skills';
import { removeSkills, setupSkills } from '@visor/shared/skills/managed-skills.node';

const BINARY = 'apps/cli/dist/visor';

const unlessMissing = (error: unknown) => {
  if (!isMissing(error)) throw error;

  return undefined;
};

const realTarget = (path: string) => realpath(path).catch(unlessMissing);

const requireBinary = async (binary: string) => {
  try {
    await access(binary, constants.X_OK);

    if (!(await lstat(binary)).isFile()) throw new Error('Not a binary file.');
  } catch {
    throw new Error(`Missing executable ${binary}. Run bun run cli:build first.`);
  }
};

const linkOwnership = async (link: string, repo: string, binary: string) => {
  const entry = await lstat(link).catch(unlessMissing);

  if (!entry) return 'missing';

  if (!entry.isSymbolicLink()) return 'foreign';

  const live = await realTarget(link);

  if (live !== undefined) return live === (await realTarget(binary)) ? 'owned' : 'foreign';

  const target = resolve(await realpath(dirname(link)), await readlink(link));

  return target === binary || target === resolve(await realpath(repo), BINARY)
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

  const binary = resolve(repo, BINARY);
  const link = resolve(bin, 'visor');

  if (action === 'install') await requireBinary(binary);

  const ownership = await linkOwnership(link, repo, binary);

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
