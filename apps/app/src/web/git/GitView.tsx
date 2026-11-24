import type { GitTarget } from '@visor/shared/git';
import type { FC } from 'react';

import type { OutsideTree } from '@/web/diff/DiffBrowser';

import { ChangeView } from './ChangeView';
import { CommitView } from './CommitView';
import { type GitView as View, gitViewPath, parseGitView } from './git-views';
import { GraphView } from './GraphView';

type GitViewProps = {
  target: GitTarget;
  path: string;
  onOpen: (path: string) => void;
  /** Where a commit's files are listed outside it, as Code's sidebar does. */
  outsideTree?: OutsideTree;
  onAsked?: (key: string) => void;
};

export const GitView: FC<GitViewProps> = ({ target, path, onOpen, outsideTree, onAsked }) => {
  const view = parseGitView(path);
  const open = (next: View) => onOpen(gitViewPath(next));

  if (view?.kind === 'graph')
    return (
      <GraphView
        target={target}
        onOpenCommit={(row) => open({ kind: 'commit', id: row.id })}
        onAsked={onAsked}
      />
    );

  if (view?.kind === 'commit')
    return <CommitView target={target} id={view.id} outsideTree={outsideTree} onAsked={onAsked} />;

  if (view?.kind === 'change')
    return (
      <ChangeView
        target={target}
        path={view.path}
        side={view.side}
        onSide={(side) => open({ ...view, side })}
      />
    );

  return <p className="code-unavailable">Visor can't show this tab.</p>;
};
