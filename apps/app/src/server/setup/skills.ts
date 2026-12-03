import { existsSync } from 'node:fs';
import { cp, mkdir } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type { SkillChecks } from '@visor/shared/setup';

import { abbreviateHome } from '~/server/files/paths';
import { homeDirectory } from '~/server/runtime/home';
import { readSkills } from '~/server/skills/catalog';

// oxlint-disable-next-line visor/comments
/**
 * The skills a release build carries for setup to recommend, and whether each is already in the
 * owner's directory. Visor itself only reads the owner's directory, so a skill works once it's installed.
 */
export const checkSkills = (
  directory: string,
  bundled?: string,
  home = homeDirectory(),
): SkillChecks => {
  const shown = abbreviateHome(directory, home);

  if (!bundled) return { folder: shown, skills: [] };

  const installed = new Set(readSkills(directory).map((skill) => skill.name));

  return {
    folder: shown,
    skills: readSkills(bundled).map((skill) => ({
      name: skill.name,
      description: skill.description,
      installed: installed.has(skill.name),
    })),
  };
};

// oxlint-disable-next-line visor/comments
/**
 * Copies the named skills from the app into the owner's directory. One they already have, or a directory
 * already there by that name, is theirs and stays; a directory Visor can't read as a skill is named in the
 * error, so the owner can move it aside.
 */
export const installSkills = async (
  directory: string,
  bundled: string | undefined,
  names: string[],
) => {
  if (!bundled) throw new Error("This app doesn't carry any skills.");

  const wanted = new Set(names);
  const installed = new Set(readSkills(directory).map((skill) => skill.name));

  await mkdir(directory, { recursive: true });

  const blocked: string[] = [];

  // oxlint-disable-next-line react-doctor/async-defer-await -- The copies fill `blocked`, so the check after them needs them done.
  const copies = await Promise.allSettled(
    readSkills(bundled)
      .filter((skill) => wanted.has(skill.name) && !installed.has(skill.name))
      .map(async (skill) => {
        const target = join(directory, basename(skill.baseDir));

        if (existsSync(target)) {
          blocked.push(basename(skill.baseDir));

          return;
        }

        await cp(skill.baseDir, target, { recursive: true, errorOnExist: true, force: false });
      }),
  );

  if (blocked.length) {
    throw new Error(
      `Your skills directory already has ${blocked.sort().join(', ')}, which Visor can't read as a skill. Move it aside, then install again.`,
    );
  }

  if (copies.some((copy) => copy.status === 'rejected')) {
    throw new Error("Some skills couldn't be copied into your skills directory.");
  }

  return checkSkills(directory, bundled);
};
