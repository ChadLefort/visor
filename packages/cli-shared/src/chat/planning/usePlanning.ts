import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { LinkedPlanningSchema } from '@visor/shared/todos/planning';

import { linkEvent } from '../backend/actions';
import { readKey, useRead } from '../backend/useRead';
import { useRun } from '../conversation/useRun';

export const PLANNING = { chat: 'planning', todo: 'todo-events' } as const;

export const usePlanning = (chat: string) =>
  useRead({
    name: PLANNING.chat,
    path: `/api/planning/${encodeURIComponent(chat)}`,
    schema: LinkedPlanningSchema,
    wanted: true,
  });

export const useRefreshPlanning = () => {
  const client = useQueryClient();

  return () =>
    Promise.all(
      Object.values(PLANNING).map((name) => client.invalidateQueries({ queryKey: readKey(name) })),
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
