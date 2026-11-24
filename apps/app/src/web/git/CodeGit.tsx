import { useNavigate } from '@tanstack/react-router';
import type { EditorGit } from '@visor/editor/host';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { CSSProperties } from 'react';

import { SidebarResize } from '@/web/dashboard/resize/SidebarResize';
import { useSidebarWidth } from '@/web/preferences/sidebar-widths';

import { gitViewPath, parseGitView } from './git-views';
import { GitPanel } from './GitPanel';

/**
 * Git in the Code view, for a folder: the panel beside the code, as wide as the conversation's
 * panel and the Git window's, which all resize together, and its views in tabs.
 */
export const CodeGitPanel: EditorGit['Panel'] = ({ folder, tab, onTab, onOpen, showing }) => {
  const view = showing ? parseGitView(showing) : undefined;
  const navigate = useNavigate();
  const width = useSidebarWidth('details');

  return (
    // Code's view keeps its own keys; Git beside it moves as the page does.
    <div
      className="git-side"
      style={{ '--git-side-width': `${width}px` } as CSSProperties}
      {...{ [VIM.scope]: 'off' }}
    >
      <SidebarResize side="details" />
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
    </div>
  );
};
