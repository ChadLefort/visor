import type { JiraBoardOpened } from '@visor/shared/jira/jira-boards';
import { toast } from '@visor/ui/toasts/toast';
import { useState } from 'react';

import { useBoardList, useDefaultBoard, useJiraConnection } from '~/web/jira/board-queries';

export const JIRA_PARTS = ['Connect', 'Board', 'Mapping', 'Projects', 'Ready'] as const;

export const useJiraSetup = (
  defaultBoard: number | undefined,
  onOpened: (opened: JiraBoardOpened) => void,
) => {
  const [part, setPart] = useState(0);
  const [picked, setPicked] = useState<number>();
  const [opened, setOpened] = useState<JiraBoardOpened>();
  const connection = useJiraConnection();
  const connected = connection.data?.connected === true;
  const boards = useBoardList(connected);
  const setDefault = useDefaultBoard();
  const chosen = picked ?? defaultBoard;

  const pickBoard = (id: number) =>
    setDefault.mutate(id, {
      onSuccess: (result) => {
        setOpened(result);
        onOpened(result);
        setPart(2);
      },
      onError: (error) => toast.error("Couldn't open the board", { error }),
    });

  return {
    part,
    connection,
    connected,
    boards,
    chosen,
    choose: setPicked,
    unsure: opened?.board.id === chosen ? opened?.unsure : undefined,
    busy: setDefault.isPending,
    waiting: part === 1 && chosen === undefined,
    next: () => {
      if (part === JIRA_PARTS.length - 1 || (part === 0 && !connected)) return false;

      if (part === 1) {
        if (chosen !== undefined && opened?.board.id === chosen) setPart(2);
        else if (chosen !== undefined) pickBoard(chosen);

        return true;
      }

      setPart((previous) => previous + 1);

      return true;
    },
    back: () => {
      if (part === 0) return false;

      setPart((previous) => previous - 1);

      return true;
    },
  };
};

export type JiraSetup = ReturnType<typeof useJiraSetup>;
