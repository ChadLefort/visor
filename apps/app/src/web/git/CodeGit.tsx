import { useNavigate } from '@tanstack/react-router';
import type { EditorGit } from '@visor/editor/host';

import { gitViewPath, parseGitView } from './git-views';
import { GitPanel } from './GitPanel';
import { GitView } from './GitView';

/** Git in the Code view, for a folder: the panel beside the code, and its views in tabs. */
export const CodeGitPanel: EditorGit['Panel'] = ({ folder, tab, onTab, onOpen, showing }) => {
  const view = showing ? parseGitView(showing) : undefined;
  const navigate = useNavigate();

  return (
    <GitPanel
      target={{ folder }}
      tab={tab}
      onTab={onTab}
      onOpenFile={(path, side) => onOpen(gitViewPath({ kind: 'change', side, path }))}
      onOpenCommit={(row) => onOpen(gitViewPath({ kind: 'commit', id: row.id }))}
      onOpenGraph={() => onOpen(gitViewPath({ kind: 'graph' }))}
      selectedCommit={view?.kind === 'commit' ? view.id : undefined}
      onAsked={(key) => void navigate({ to: '/chat/$key', params: { key } })}
    />
  );
};

export const CodeGitView: EditorGit['View'] = ({ folder, path, onOpen }) => (
  <GitView target={{ folder }} path={path} onOpen={onOpen} />
);
