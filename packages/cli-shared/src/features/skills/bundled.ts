import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import type { SkillBundle } from '@visor/shared/skills/managed-skills';
import { readSkillDirectory } from '@visor/shared/skills/managed-skills.node';
import * as z from 'zod/mini';

const ReleaseSkillsSchema = z.object({ skills: z.array(z.string()) });

const DESKTOP = resolve(import.meta.dir, '../../../../../apps/app/desktop');

const lastCommitTime = (directory: string) => {
  const git = Bun.spawnSync(['git', '-C', directory, 'log', '-1', '--format=%ct', '--', '.'], {
    stdin: 'ignore',
    stderr: 'ignore',
  });

  const seconds = Number(git.stdout.toString().trim());

  return git.success && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
};

export const readRepositorySkills = (): SkillBundle[] => {
  const release = ReleaseSkillsSchema.parse(
    JSON.parse(readFileSync(join(DESKTOP, 'release.json'), 'utf8')),
  );

  const directory = join(DESKTOP, 'skills');
  const version = lastCommitTime(directory);
  const skills = readSkillDirectory(directory, release.skills, 'visor');

  return version === undefined ? skills : skills.map((skill) => ({ ...skill, version }));
};

export const loadBundledSkills = (): readonly SkillBundle[] =>
  Bun.main.startsWith('/$bunfs/') ? [] : readRepositorySkills();
