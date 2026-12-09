import { OBJECT_ID, shortCommit } from '@visor/shared/git/commit-ids';

import type { GitSide } from './git-api';

export type GitView =
  | { kind: 'graph' }
  | { kind: 'commit'; id: string }
  | { kind: 'change'; side: GitSide; path: string };

// Code's file paths are relative, so the leading slash keeps these apart.
const ROOT = '/git/';

export const gitViewPath = (view: GitView) => {
  if (view.kind === 'graph') return `${ROOT}graph`;

  if (view.kind === 'commit') return `${ROOT}commit/${view.id}`;

  return `${ROOT}${view.side}/${view.path}`;
};

export const parseGitView = (path: string): GitView | undefined => {
  if (!path.startsWith(ROOT)) return;

  const [kind = '', ...rest] = path.slice(ROOT.length).split('/');
  const tail = rest.join('/');

  if (kind === 'graph') return { kind: 'graph' };

  if (kind === 'commit' && OBJECT_ID.test(tail)) return { kind: 'commit', id: tail };

  if ((kind === 'staged' || kind === 'unstaged') && tail) {
    return { kind: 'change', side: kind, path: tail };
  }
};

export const gitTabLabel = (path: string) => {
  const view = parseGitView(path);

  if (!view) return { name: path, title: path };

  if (view.kind === 'graph') return { name: 'Graph', title: 'Every branch' };

  if (view.kind === 'commit') return { name: shortCommit(view.id), title: `Commit ${view.id}` };

  return {
    name: `${view.path.split('/').at(-1) ?? view.path} · ${view.side === 'staged' ? 'Staged' : 'Changes'}`,
    title: `${view.path}, ${view.side}`,
  };
};

export const hasFiles = (path: string) => {
  const kind = parseGitView(path)?.kind;

  return kind === 'commit' || kind === 'change';
};
