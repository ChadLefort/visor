import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { ToolCheck } from '@visor/shared/setup';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { SetupApp } from '~/server/setup/route';

const TOOLS_KEY = ['setup', 'tools'] as const;
const SKILLS_KEY = ['setup', 'skills'] as const;

const setup = hc<SetupApp>('/api').setup;

export const useToolChecks = () =>
  useQuery({
    queryKey: TOOLS_KEY,
    queryFn: ({ signal }) => call(setup.tools.$get(undefined, { init: { signal } })),
    staleTime: 0,
  });

/** Links a CLI the app carries into ~/.local/bin, so it works in Terminal too. */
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

/** The skills the app carries, and which of them the owner's folder already has. */
export const useSkillChecks = () => useQuery(skillChecksOptions);

/** The skills setup installs on leaving its Skills step: the missing ones the owner left checked. */
export const chosenSkills = async (client: QueryClient, declined: readonly string[] = []) => {
  // Skills that can't be checked can't be installed either; the step already shows why.
  const checks = await client.ensureQueryData(skillChecksOptions).catch(() => undefined);

  return (checks?.skills ?? [])
    .filter((skill) => !skill.installed && !declined.includes(skill.name))
    .map((skill) => skill.name);
};

/** Copies skills from the app into the owner's skills folder. */
export const useInstallSkills = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (names: string[]) => call(setup.skills.install.$post({ json: { names } })),
    onSuccess: (checks) => client.setQueryData(SKILLS_KEY, checks),
    // A partly failed install still copied some skills, so the list reads the folder again.
    onError: () => client.invalidateQueries({ queryKey: SKILLS_KEY }),
  });
};

/**
 * What a restart would pick up, without one: the backend reads the login shell and Pi's models
 * again, so a token, tool, sign-in or model extension added during setup works at once.
 */
export const useRefreshBackend = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(setup.refresh.$post()),
    onSettled: () => client.invalidateQueries(),
  });
};
