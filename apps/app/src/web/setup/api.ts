import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { ToolCheck } from '@visor/shared/setup/setup';
import { skillsToInstall } from '@visor/shared/setup/skill-choice';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { SetupApp } from '~/server/setup/route';
import { installedToolsOptions } from '~/web/data/installed-tools';

const TOOLS_KEY = ['setup', 'tools'] as const;
export const SKILLS_KEY = ['setup', 'skills'] as const;

const setup = hc<SetupApp>('/api').setup;

export const useToolChecks = () =>
  useQuery({
    queryKey: TOOLS_KEY,
    queryFn: ({ signal }) => call(setup.tools.$get(undefined, { init: { signal } })),
    staleTime: 0,
  });

/** Checks the tools again, and whether to show what needs one, like the GitHub page. */
export const useCheckToolsAgain = () => {
  const client = useQueryClient();

  return () => {
    void client.invalidateQueries({ queryKey: TOOLS_KEY });
    void client.invalidateQueries({ queryKey: installedToolsOptions.queryKey });
  };
};

export const useLinkTool = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (tool: ToolCheck['tool']) => call(setup.tools.link.$post({ json: { tool } })),
    onSuccess: () => client.invalidateQueries({ queryKey: TOOLS_KEY }),
  });
};

const skillChecksOptions = queryOptions({
  queryKey: SKILLS_KEY,
  queryFn: ({ signal }) => call(setup.skills.$get(undefined, { init: { signal } })),
  staleTime: 0,
});

export const useSkillChecks = () => useQuery(skillChecksOptions);

export const chosenSkills = async (client: QueryClient, declined: readonly string[] = []) => {
  // Skills that can't be checked can't be installed either; the step already shows why.
  const checks = await client
    .query({ ...skillChecksOptions, staleTime: 'static' })
    .catch(() => undefined);

  return skillsToInstall(checks?.skills ?? [], declined).map((skill) => skill.name);
};

export const installSkills = (names: string[], force?: boolean) =>
  call(setup.skills.install.$post({ json: force ? { names, force } : { names } }));

export const removeSkills = (names: string[], force?: boolean) =>
  call(setup.skills.remove.$post({ json: force ? { names, force } : { names } }));

export const useInstallSkills = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (names: string[]) => installSkills(names),
    onSuccess: (checks) => client.setQueryData(SKILLS_KEY, checks),
    onError: () => client.invalidateQueries({ queryKey: SKILLS_KEY }),
  });
};

export const useRefreshBackend = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(setup.refresh.$post()),
    onSettled: () => client.invalidateQueries(),
  });
};
