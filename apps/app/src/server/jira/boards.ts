import { reconcileBoard, savedBoard } from '@visor/shared/jira/jira-boards';
import type { JiraBoardList, JiraBoardRead } from '@visor/shared/jira/jira-boards';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import type {
  SettingsSnapshot,
  SettingsUpdate,
  SettingsValues,
} from '@visor/shared/settings/settings';

import type { JiraView } from './board-reads';

const MAX_OPENED = 20;
const AT_ONCE = 3;

type BoardSettings = {
  snapshot: () => Promise<SettingsSnapshot>;
  update: (input: SettingsUpdate) => Promise<SettingsSnapshot>;
};

type BoardOptions = { view: () => JiraView; settings: BoardSettings; now?: () => Date };

type SavedBoards = Pick<SettingsValues, 'jiraBoard' | 'jiraBoards'>;

const withBoard = ({ jiraBoard, jiraBoards = [] }: SavedBoards, board: JiraBoard): SavedBoards => {
  if (jiraBoard.id === board.id) return { jiraBoard: board, jiraBoards };

  const others = jiraBoards.filter((item) => item.id !== board.id);
  const kept = jiraBoards.some((item) => item.id === board.id);

  return {
    jiraBoard,
    jiraBoards: kept
      ? jiraBoards.map((item) => (item.id === board.id ? board : item))
      : [...others, board].slice(-MAX_OPENED),
  };
};

export const forgetBoards = async (settings: BoardSettings) => {
  const { revision, settings: values } = await settings.snapshot();

  await settings.update({
    revision,
    settings: { ...values, jiraBoard: DEFAULT_JIRA_BOARD, jiraBoards: [] },
  });
};

const withDefault = ({ jiraBoard, jiraBoards = [] }: SavedBoards, board: JiraBoard) => ({
  jiraBoard: board,
  jiraBoards: [
    ...jiraBoards.filter((item) => item.id !== board.id),
    ...(jiraBoard.id === undefined || jiraBoard.id === board.id ? [] : [jiraBoard]),
  ],
});

export const createJiraBoards = ({ view, settings, now = () => new Date() }: BoardOptions) => {
  let kept: { view: JiraView; list: JiraBoardList } | undefined;

  const save = async (change: (saved: SavedBoards) => SavedBoards) => {
    const { revision, settings: values } = await settings.snapshot();
    const next = change(values);

    if (Bun.deepEquals(next, { jiraBoard: values.jiraBoard, jiraBoards: values.jiraBoards })) {
      return;
    }

    await settings.update({ revision, settings: { ...values, ...next } });
  };

  const readList = async (signal?: AbortSignal) => {
    const read = view();
    const list = { ...(await read.boards(signal)), readAt: now().toISOString() };

    kept = { view: read, list };

    return list;
  };

  const open = async (id: number, signal?: AbortSignal) => {
    const read = await view().readBoard(id, signal);
    const opened = reconcileBoard(read, savedBoard((await settings.snapshot()).settings, id));

    await save((saved) => withBoard(saved, opened.board));

    return opened;
  };

  const refreshSaved = async (signal?: AbortSignal) => {
    const { settings: values } = await settings.snapshot();
    const saved = [values.jiraBoard, ...(values.jiraBoards ?? [])].filter(({ id }) => id);
    const statuses = await view().statuses(signal);
    const reads: JiraBoardRead[] = [];
    const failed: string[] = [];

    for (let start = 0; start < saved.length; start += AT_ONCE) {
      const batch = await Promise.allSettled(
        saved
          .slice(start, start + AT_ONCE)
          .map(({ id }) => view().readBoard(Number(id), signal, statuses)),
      );

      batch.forEach((result, index) => {
        if (result.status === 'fulfilled') reads.push(result.value);
        else failed.push(saved[start + index]?.name ?? '');
      });
    }

    await save((current) =>
      reads.reduce(
        (next, read) => withBoard(next, reconcileBoard(read, savedBoard(next, read.id)).board),
        current,
      ),
    );

    return failed;
  };

  return {
    list: (signal?: AbortSignal) =>
      kept?.view === view() ? Promise.resolve(kept.list) : readList(signal),
    refresh: async (signal?: AbortSignal) => {
      const fresh = await readList(signal);
      const failed = await refreshSaved(signal);

      return { ...fresh, ...(failed.length ? { failed } : {}) };
    },
    search: (query: string, signal?: AbortSignal) => view().searchBoards(query, signal),
    open,
    setDefault: async (id: number, signal?: AbortSignal) => {
      const opened = await open(id, signal);

      await save((saved) => withDefault(saved, opened.board));

      return opened;
    },
  };
};

export type JiraBoards = ReturnType<typeof createJiraBoards>;
