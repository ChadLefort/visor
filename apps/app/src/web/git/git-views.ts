import type { GitSide } from './git-api';

/**
 * Git's views as the Code view opens them in tabs, by a path no file has: files are relative, these
 * start with a slash.
 */
export type GitView =
  | { kind: 'graph' }
  | { kind: 'commit'; id: string }
  | { kind: 'change'; side: GitSide; path: string };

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

  if (kind === 'commit' && /^[a-f0-9]{40}$/.test(tail)) return { kind: 'commit', id: tail };

  if ((kind === 'staged' || kind === 'unstaged') && tail)
    return { kind: 'change', side: kind, path: tail };
};

/** A view's tab: its short name, and the whole of it for the tooltip. */
export const gitTabLabel = (path: string) => {
  const view = parseGitView(path);

  if (!view) return { name: path, title: path };

  if (view.kind === 'graph') return { name: 'Graph', title: 'Every branch' };

  if (view.kind === 'commit') return { name: view.id.slice(0, 7), title: `Commit ${view.id}` };

  return {
    name: `${view.path.split('/').at(-1) ?? view.path} · ${view.side === 'staged' ? 'Staged' : 'Changes'}`,
    title: `${view.path}, ${view.side}`,
  };
};

/** Whether a view lists files of its own for Code's sidebar: a commit or a change does, the graph doesn't. */
export const hasFiles = (path: string) => {
  const kind = parseGitView(path)?.kind;

  return kind === 'commit' || kind === 'change';
};
