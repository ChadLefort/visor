import { createCliSkills, createSkillManager } from './skills';

export const bundledSkillManager = (bundled: string | undefined) =>
  createSkillManager(
    bundled,
    createCliSkills(async () => ({ status: 'missing' })),
  );
