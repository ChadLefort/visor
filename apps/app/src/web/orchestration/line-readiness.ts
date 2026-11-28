import { useQueries, useQuery } from '@tanstack/react-query';
import { instanceRefusal } from '@visor/shared/instance-refusal';
import { mentionInstances } from '@visor/shared/mentions';
import type { RunInstances, SplitLine } from '@visor/shared/orchestration';

import { linkOptions } from '~/web/settings/instances/link-hooks';

import { repositoryInstancesOptions } from './instances';

/** What holds a line back from Start, or what its instance does first, in words beside it. */
export type LineReadiness = { state: 'checking' | 'blocked' | 'clones'; text: string };

/** How the instance `url`, called `name`, stands for a line, from what it answered. */
const lineReadiness = (
  name: string,
  url: string,
  answers: RunInstances | undefined,
  loading: boolean,
): LineReadiness | undefined => {
  if (loading) return { state: 'checking', text: `Checking ${name}` };

  const answer = answers?.instances.find((item) => item.url === url);

  if (!answer) return undefined;

  const refused = instanceRefusal({ ...answer, name }, answers?.repository);

  if (refused) return { state: 'blocked', text: refused };

  if (answer.repository !== 'missing') return undefined;

  return {
    state: 'clones',
    text: `${name} clones ${answers?.repository ?? 'the repository'} first, then starts the run.`,
  };
};

const hostOf = (url: string) => URL.parse(url)?.host ?? url;

/** How each line that names another instance stands there, by the line's id. */
export const useLineReadiness = (lines: readonly SplitLine[], home: string | undefined) => {
  const members = useQuery({ ...linkOptions, staleTime: 60_000, select: mentionInstances }).data;
  const placed = lines.filter((line) => line.instance);
  const projectOf = (line: SplitLine) => line.project ?? home ?? '';
  const projects = [...new Set(placed.map(projectOf))];

  const answers = useQueries({
    queries: projects.map((project) => repositoryInstancesOptions(project)),
  });

  return new Map(
    placed.map((line) => {
      const url = line.instance ?? '';
      const query = answers[projects.indexOf(projectOf(line))];
      const name = members?.find((member) => member.url === url)?.name ?? hostOf(url);

      return [line.id, lineReadiness(name, url, query?.data, Boolean(query?.isLoading))] as const;
    }),
  );
};
