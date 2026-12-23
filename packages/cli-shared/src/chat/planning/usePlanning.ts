import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { LinkedPlanningSchema } from '@visor/shared/todos/planning';

import { linkEvent } from '../backend/actions';
import { answersOf } from '../backend/query-keys';
import { useRead } from '../backend/useRead';

export const usePlanning = (chat: string) =>
  useRead({
    path: apiPath('planning', { key: chat }),
    schema: LinkedPlanningSchema,
  });

export const useRefreshPlanning = () => {
  const client = useQueryClient();

  return () =>
    Promise.all(
      [API_PATHS.planning, API_PATHS.todoEvents].map((route) =>
        client.invalidateQueries({ queryKey: answersOf(route) }),
      ),
    );
};

export const useLinkEvent = () => {
  const { chats } = useApp();
  const run = useRun();
  const refresh = useRefreshPlanning();

  return (link: Parameters<typeof linkEvent>[1]) =>
    run(async () => {
      await linkEvent(chats, link);
      await refresh();
    });
};
