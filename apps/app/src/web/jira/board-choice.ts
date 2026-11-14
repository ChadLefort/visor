import type { JiraBoard } from '@visor/shared/jira-panel';
import { hasFields, isStringList, latest, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

type BoardChoice = {
  /** The board this device last picked, by Jira's id; none opens the default board. */
  current: number | null;
  /** Boards picked on this device, latest first. */
  recent: number[];
  /** Boards whose backlog this device shows, latest first; every other board hides its backlog. */
  backlogs: string[];
};

const RECENT = 5;
const BACKLOGS = 20;

const isBoardId = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;

/** The board each device follows, so a phone and a desk can each keep their own. */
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

/** Follows `id` on this device, and puts it first among the recent boards. */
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

/** Whether this device shows the board's backlog, which it hides until asked. */
export const useBacklogShown = (board: JiraBoard) =>
  useStore(boardChoice, (state) => state.backlogs.includes(backlogKey(board)));

/** Shows or hides the board's backlog on this device. */
export const showBacklog = (board: JiraBoard, shown: boolean) => {
  const key = backlogKey(board);
  const others = latest(boardChoice).backlogs.filter((item) => item !== key);

  boardChoice.setState({ backlogs: shown ? [key, ...others].slice(0, BACKLOGS) : others });
};
