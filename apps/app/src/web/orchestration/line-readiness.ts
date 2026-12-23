import { useQueries, useQuery } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import { mentionInstances } from '@visor/shared/composer/mentions';
import { vmOf } from '@visor/shared/vms/runs-in';
import type { InstanceStart, SplitLine } from '@visor/shared/workflow/orchestration';

import { linkOptions } from '~/web/settings/instances/link-hooks';

import { repositoryInstancesOptions } from './instances';

export type LineReadiness = InstanceStart | { state: 'checking'; text: string };

const hostOf = (url: string) => URL.parse(url)?.host ?? url;

type Home = Pick<Ticket, 'repository' | 'workspace' | 'vm'>;

export const useLineReadiness = (lines: readonly SplitLine[], home: Home) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const members = link && mentionInstances(link, vmOf(home));
  const placed = lines.filter((line) => line.instance);
  const projectOf = (line: SplitLine) => line.project ?? home.repository ?? '';
  const projects = [...new Set(placed.map(projectOf))];

  const answers = useQueries({
    queries: projects.map((project) => repositoryInstancesOptions(project)),
  });

  return new Map(
    placed.map((line) => {
      const url = line.instance ?? '';
      const query = answers[projects.indexOf(projectOf(line))];
      const name = members?.find((member) => member.url === url)?.name ?? hostOf(url);

      const readiness: LineReadiness | undefined = query?.isLoading
        ? { state: 'checking', text: `Checking ${name}` }
        : query?.data?.instances.find((item) => item.url === url)?.start;

      return [line.id, readiness] as const;
    }),
  );
};
