import type { JiraBoardOpened } from '@visor/shared/jira-boards';
import { toast } from '@visor/ui/toast';
import { useState } from 'react';

import { useBoardList, useDefaultBoard, useJiraConnection } from '~/web/jira/board-queries';

export const JIRA_PARTS = ['Connect', 'Board', 'Mapping', 'Projects', 'Ready'] as const;

/**
 * Setup's Jira step in five parts: the connection, a board, its guessed mapping, the projects its
 * tickets work in, and what Visor does with it. Without a connection, Continue goes on past Jira,
 * as Skip does.
 */
export const useJiraSetup = (
  defaultBoard: number | undefined,
  onOpened: (opened: JiraBoardOpened) => void,
) => {
  const [part, setPart] = useState(0);
  const [chosen, setChosen] = useState(defaultBoard);
  const [opened, setOpened] = useState<JiraBoardOpened>();
  const connection = useJiraConnection();
  const connected = connection.data?.connected === true;
  const boards = useBoardList(connected);
  const setDefault = useDefaultBoard();

  // Picking a board makes it the default, which reads its columns and guesses their stages.
  const pickBoard = (id: number) =>
    setDefault.mutate(id, {
      onSuccess: (result) => {
        setOpened(result);
        onOpened(result);
        setPart(2);
      },
      // Continue picks it again, so the toast needs no Try again.
      onError: (error) => toast.error("Couldn't open the board", { error }),
    });

  return {
    part,
    connection,
    connected,
    boards,
    chosen,
    choose: setChosen,
    unsure: opened?.board.id === chosen ? opened?.unsure : undefined,
    busy: setDefault.isPending,
    /** The board part needs a pick before Continue. */
    waiting: part === 1 && chosen === undefined,
    /** Moves on within Jira; false once there's nothing more here and setup goes on. */
    next: () => {
      if (part === JIRA_PARTS.length - 1 || (part === 0 && !connected)) return false;

      // The board part waits for a pick, then for Jira to read it. The board already read keeps its
      // edited mapping, so coming back to it reads nothing.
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
