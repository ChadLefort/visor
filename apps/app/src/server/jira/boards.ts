import {
  type JiraBoardList,
  type JiraBoardRead,
  reconcileBoard,
  savedBoard,
} from '@visor/shared/jira-boards';
import type { JiraBoard } from '@visor/shared/jira-panel';
import type { SettingsSnapshot, SettingsUpdate, SettingsValues } from '@visor/shared/settings';

import type { JiraView } from './board-reads';

// Boards opened on a device beyond this many let the oldest go.
const MAX_OPENED = 20;
// How many boards a refresh reads from Jira at once.
const AT_ONCE = 3;

type BoardSettings = {
  snapshot: () => Promise<SettingsSnapshot>;
  update: (input: SettingsUpdate) => Promise<SettingsSnapshot>;
};

type BoardOptions = { view: () => JiraView; settings: BoardSettings; now?: () => Date };

type SavedBoards = Pick<SettingsValues, 'jiraBoard' | 'jiraBoards'>;

// Puts the board where it was saved, or with the opened boards when it's new.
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

// The default board changes places with an opened one. A built-in default, not from Jira, goes, and
// so does the old copy when the board was already the default.
const withDefault = ({ jiraBoard, jiraBoards = [] }: SavedBoards, board: JiraBoard) => ({
  jiraBoard: board,
  jiraBoards: [
    ...jiraBoards.filter((item) => item.id !== board.id),
    ...(jiraBoard.id === undefined || jiraBoard.id === board.id ? [] : [jiraBoard]),
  ],
});

/**
 * The boards the owner can pick, and opening one: Visor reads its columns again and keeps the
 * mapping saved for each status, guessing the rest of a board it hasn't seen.
 */
export const createJiraBoards = ({ view, settings, now = () => new Date() }: BoardOptions) => {
  let listed: JiraBoardList | undefined;

  const save = async (change: (saved: SavedBoards) => SavedBoards) => {
    const { revision, settings: values } = await settings.snapshot();
    const next = change(values);

    if (Bun.deepEquals(next, { jiraBoard: values.jiraBoard, jiraBoards: values.jiraBoards }))
      return;

    await settings.update({ revision, settings: { ...values, ...next } });
  };

  const readList = async (signal?: AbortSignal) => {
    listed = { ...(await view().boards(signal)), readAt: now().toISOString() };

    return listed;
  };

  const open = async (id: number, signal?: AbortSignal) => {
    const read = await view().readBoard(id, signal);
    const opened = reconcileBoard(read, savedBoard((await settings.snapshot()).settings, id));

    await save((saved) => withBoard(saved, opened.board));

    return opened;
  };

  // Each saved board's columns again, a few at a time with Jira's statuses read once. A board Jira
  // can't read keeps what was saved, and the refresh names it.
  const refreshSaved = async (signal?: AbortSignal) => {
    const { settings: values } = await settings.snapshot();
    const saved = [values.jiraBoard, ...(values.jiraBoards ?? [])].filter(({ id }) => id);
    const statuses = await view().statuses(signal);
    const reads: JiraBoardRead[] = [];
    const failed: string[] = [];

    for (let start = 0; start < saved.length; start += AT_ONCE) {
      // Each batch waits for the one before, so a big list doesn't flood Jira.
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
    list: (signal?: AbortSignal) => (listed ? Promise.resolve(listed) : readList(signal)),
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
