import { latest } from '@visor/ui/state/persisted';

import { workspace } from '../workspace/store';
import { isViewTab } from './view-tabs';

/** Per project and per device: the tabs closed, to reopen, and the files opened, to pick from. */
type History = 'closed' | 'recent';

const LIMIT = 50;

// Read again first, so a change here can't drop one another window just made.
const listIn = (history: History, folder: string) => latest(workspace)[history][folder] ?? [];

const keep = (history: History, folder: string, paths: string[]) =>
  workspace.setState((state) => ({ [history]: { ...state[history], [folder]: paths } }));

const putFirst = (history: History, folder: string, path: string) =>
  keep(history, folder, [
    path,
    ...listIn(history, folder)
      .filter((item) => item !== path)
      .slice(0, LIMIT - 1),
  ]);

export const noteClosedTab = (folder: string, path: string) => putFirst('closed', folder, path);

/** The last tab closed that can open, forgetting it and any closed since that can't. */
export const takeClosedTab = (folder: string, canOpen: (path: string) => boolean) => {
  const paths = listIn('closed', folder);
  const at = paths.findIndex(canOpen);

  keep('closed', folder, at < 0 ? [] : paths.slice(at + 1));

  return paths[at];
};

export const noteRecentFile = (folder: string, path: string) => {
  if (!isViewTab(path)) putFirst('recent', folder, path);
};

/** The files opened here, most recent first. */
export const recentFiles = (folder: string) => listIn('recent', folder);
