import { useNavigate } from '@tanstack/react-router';
import type { EditorGit } from '@visor/editor/host';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';

import { SidebarResize } from '~/web/dashboard/resize/SidebarResize';
import { useSidebarWidth } from '~/web/preferences/sidebar-widths';

import { gitViewPath, parseGitView } from './git-views';
import { GitPanel } from './GitPanel';

export const CodeGitPanel: EditorGit['Panel'] = ({ directory, tab, onTab, onOpen, showing }) => {
  const view = showing ? parseGitView(showing) : undefined;
  const navigate = useNavigate();
  const width = useSidebarWidth('details');

  return (
    <div
      className="git-side"
      style={cssVars({ '--git-side-width': `${width}px` })}
      {...{ [VIM.scope]: 'off' }}
    >
      <SidebarResize side="details" />
      <GitPanel
        key={directory}
        target={{ folder: directory }}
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
