import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import { PositiveIdSchema } from '@visor/shared/shown-text';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

const BoardChoiceSchema = z.object({
  current: z.nullable(PositiveIdSchema),
  recent: z.array(PositiveIdSchema),
  backlogs: z.array(z.string()),
});

const RECENT = 5;
const BACKLOGS = 20;

export const boardChoice = persistedStore<z.infer<typeof BoardChoiceSchema>>({
  key: 'visor:jira:board',
  defaults: { current: null, recent: [], backlogs: [] },
  schema: z.partial(BoardChoiceSchema),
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
