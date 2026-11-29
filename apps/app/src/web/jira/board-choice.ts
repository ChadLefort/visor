import type { JiraBoard } from '@visor/shared/jira-panel';
import { hasFields, isStringList, latest, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

type BoardChoice = {
  current: number | null;
  recent: number[];
  backlogs: string[];
};

const RECENT = 5;
const BACKLOGS = 20;

const isBoardId = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;

export const boardChoice = persistedStore<BoardChoice>({
  key: 'visor:jira:board',
  defaults: { current: null, recent: [], backlogs: [] },
  accept: (value): value is BoardChoice =>
    hasFields<BoardChoice>(value, {
      current: (field) => field === null || isBoardId(field),
      recent: (field) => Array.isArray(field) && field.every(isBoardId),
      backlogs: isStringList,
    }),
});

export const pickBoard = (id: number) => {
  const { recent } = latest(boardChoice);

  boardChoice.setState({
    current: id,
    recent: [id, ...recent.filter((item) => item !== id)].slice(0, RECENT),
  });
};

export const useBoardChoice = () => useStore(boardChoice, (state) => state.current);

export const useRecentBoards = () => useStore(boardChoice, (state) => state.recent);

// The built-in board isn't from Jira, so it has no id of its own.
const backlogKey = ({ id }: JiraBoard) => (id === undefined ? 'built-in' : String(id));

export const useBacklogShown = (board: JiraBoard) =>
  useStore(boardChoice, (state) => state.backlogs.includes(backlogKey(board)));

export const showBacklog = (board: JiraBoard, shown: boolean) => {
  const key = backlogKey(board);
  const others = latest(boardChoice).backlogs.filter((item) => item !== key);

  boardChoice.setState({ backlogs: shown ? [key, ...others].slice(0, BACKLOGS) : others });
};
