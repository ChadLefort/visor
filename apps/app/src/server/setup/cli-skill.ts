import { CLI_SKILL } from '@visor/shared/skills/managed-skills';
import type { ManagedSkillStatus } from '@visor/shared/skills/managed-skills';

import type { SkillManager } from './skills';

const THEIRS = new Set<ManagedSkillStatus | undefined>(['linked', 'foreign', 'modified']);

export const addCliSkill = async (
  skills: Pick<SkillManager, 'check' | 'install'>,
  readDirectory: () => Promise<string>,
) => {
  try {
    const directory = await readDirectory();
    const { folder, skills: found } = await skills.check(directory);
    const mine = found.find(({ name }) => name === CLI_SKILL);

    if (!mine) return `This copy of Visor has no ${CLI_SKILL} skill to add.`;

    if (THEIRS.has(mine.status)) {
      return `You already have a ${CLI_SKILL} skill in ${folder}, so Visor left it as it is.`;
    }

    await skills.install(directory, [CLI_SKILL]);

    return `The ${CLI_SKILL} skill is in ${folder}.`;
  } catch (error) {
    return `Couldn't add the ${CLI_SKILL} skill: ${error instanceof Error ? error.message : String(error)}`;
  }
};
