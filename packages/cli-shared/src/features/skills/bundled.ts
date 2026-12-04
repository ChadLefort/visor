import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import type { SkillBundle } from '@visor/shared/skills/managed-skills';
import { readSkillDirectory } from '@visor/shared/skills/managed-skills.node';
import * as z from 'zod/mini';

const ReleaseSkillsSchema = z.object({ skills: z.array(z.string()) });

export const loadBundledSkills = (): readonly SkillBundle[] => {
  if (Bun.main.startsWith('/$bunfs/')) return [];

  const desktop = resolve(import.meta.dir, '../../../../../apps/app/desktop');

  const release = ReleaseSkillsSchema.parse(
    JSON.parse(readFileSync(join(desktop, 'release.json'), 'utf8')),
  );

  return readSkillDirectory(join(desktop, 'skills'), release.skills, 'visor');
};
