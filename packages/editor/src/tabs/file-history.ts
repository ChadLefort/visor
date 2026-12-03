import { latest } from '@visor/ui/state/persisted';

import { workspace } from '../workspace/store';
import { isViewTab } from './view-tabs';

type History = 'closed' | 'recent';

const LIMIT = 50;

// Read again first, so a change here can't drop one another window just made.
const listIn = (history: History, directory: string) => latest(workspace)[history][directory] ?? [];

const keep = (history: History, directory: string, paths: string[]) =>
  workspace.setState((state) => ({ [history]: { ...state[history], [directory]: paths } }));

const putFirst = (history: History, directory: string, path: string) =>
  keep(history, directory, [
    path,
    ...listIn(history, directory)
      .filter((item) => item !== path)
      .slice(0, LIMIT - 1),
  ]);

export const noteClosedTab = (directory: string, path: string) =>
  putFirst('closed', directory, path);

export const takeClosedTab = (directory: string, canOpen: (path: string) => boolean) => {
  const paths = listIn('closed', directory);
  const at = paths.findIndex(canOpen);

  keep('closed', directory, at < 0 ? [] : paths.slice(at + 1));

  return paths[at];
};

export const noteRecentFile = (directory: string, path: string) => {
  if (!isViewTab(path)) putFirst('recent', directory, path);
};

export const recentFiles = (directory: string) => listIn('recent', directory);
