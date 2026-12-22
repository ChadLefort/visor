import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import * as z from 'zod/mini';

const SkillsSchema = z.object({
  skills: z.array(z.object({ name: z.string(), description: z.string() })),
});

export type Skill = z.infer<typeof SkillsSchema>['skills'][number];

const NO_SKILLS: readonly Skill[] = [];

export const useSkills = (wanted: boolean) => {
  const { chats } = useApp();

  const { data } = useQuery({
    queryKey: ['chat', 'skills'],
    queryFn: wanted
      ? ({ signal }) => chats.get('/api/capabilities', SkillsSchema, signal)
      : skipToken,
    staleTime: 60_000,
    retry: false,
  });

  return data?.skills ?? NO_SKILLS;
};
