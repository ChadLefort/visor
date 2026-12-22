import { API_PATHS } from '@visor/shared/api/api-paths';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const SkillsSchema = z.object({
  skills: z.array(z.object({ name: z.string(), description: z.string() })),
});

export type Skill = z.infer<typeof SkillsSchema>['skills'][number];

const NO_SKILLS: readonly Skill[] = [];

export const useSkills = (wanted: boolean) =>
  useRead({ path: API_PATHS.capabilities, schema: SkillsSchema, wanted })?.skills ?? NO_SKILLS;
