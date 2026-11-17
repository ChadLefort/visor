import { queryOptions, useQueries, useQuery } from '@tanstack/react-query';
import { type MentionInstance, mentionInstances } from '@visor/shared/mentions';
import {
  instanceRefusal,
  type RunInstances,
  RunInstancesSchema,
  type SplitLine,
} from '@visor/shared/orchestration';
import { request } from '@visor/ui/api';

import { linkOptions } from '@/web/settings/instances/link-hooks';

type RepositoryInstance = RunInstances['instances'][number];

/** Every link answer about a project's repository, which a Start the server refused reads again. */
export const REPOSITORY_INSTANCES_KEY = ['link', 'repository'] as const;

const repositoryInstancesOptions = (project: string | undefined) =>
  queryOptions({
    queryKey: [...REPOSITORY_INSTANCES_KEY, project],
    queryFn: ({ signal }) =>
      request(
        `/api/link/repository?project=${encodeURIComponent(project ?? '')}`,
        RunInstancesSchema,
        { signal },
      ),
    enabled: Boolean(project),
    staleTime: 30_000,
    // An instance that answers again, or gets the repository, frees a line it held up. The server
    // keeps each answer 10 seconds.
    refetchInterval: 15_000,
    // A folder that isn't one of the owner's projects is refused; every instance reads "Can't tell".
    retry: false,
  });

/** An instance as a picker offers it: its badge, whether it can take the work and why not. */
export type InstanceChoice = MentionInstance & { status: string; pickable: boolean };

/** What an instance can do with a project's work, in words, and whether it can take it. */
export const instanceStatus = (
  instance?: Pick<RepositoryInstance, 'online' | 'repository' | 'canClone'>,
) => {
  if (instance && !instance.online) return { status: "Doesn't answer", pickable: false };

  // Unknown, or not asked yet, it may well take the work, and says so if it can't.
  if (!instance || instance.repository === 'unknown')
    return { status: "Can't tell", pickable: true };

  if (instance.repository === 'has') return { status: 'Has the repository', pickable: true };

  return instance.canClone
    ? { status: 'Will clone it', pickable: true }
    : { status: "Doesn't have the repository", pickable: false };
};

/**
 * This instance's address and the owner's other linked instances, each with what it can do with
 * `project`'s work. None while this instance isn't linked.
 */
export const useInstanceChoices = (project: string | undefined) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const members = link ? mentionInstances(link) : [];

  const answers = useQuery({
    ...repositoryInstancesOptions(project),
    enabled: members.length > 0 && Boolean(project),
  }).data;

  const choices: InstanceChoice[] = members.map((member) => ({
    ...member,
    ...instanceStatus(answers?.instances.find((item) => item.url === member.url)),
  }));

  return { self: link?.linked ? link.self : undefined, choices };
};

/** A linked instance as Settings shows it, for its badge, by its address. */
export const useLinkMember = (url: string) =>
  useQuery({ ...linkOptions, staleTime: 60_000, select: mentionInstances }).data?.find(
    (member) => member.url === url,
  );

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
