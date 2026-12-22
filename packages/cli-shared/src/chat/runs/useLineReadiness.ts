import { useQueries } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { SplitLine } from '@visor/shared/workflow/orchestration';

import { instanceAnswers } from './useInstances';

type LineReadinessOptions = {
  lines: readonly SplitLine[];
  home?: string;
  nameOf: (url: string) => string;
};

export const useLineReadiness = ({ lines, home, nameOf }: LineReadinessOptions) => {
  const { chats } = useApp();

  const placed = lines.flatMap(({ id, instance, project = home ?? '' }) =>
    instance ? [{ id, instance, project }] : [],
  );

  const projects = [...new Set(placed.map(({ project }) => project))];
  const answers = useQueries({ queries: projects.map((path) => instanceAnswers(chats, path)) });

  return new Map(
    placed.map(({ id, instance, project }) => {
      const answer = answers[projects.indexOf(project)];

      const readiness = answer?.isLoading
        ? ({ state: 'checking', text: `Checking ${nameOf(instance)}` } as const)
        : answer?.data?.instances.find(({ url }) => url === instance)?.start;

      return [id, readiness] as const;
    }),
  );
};
