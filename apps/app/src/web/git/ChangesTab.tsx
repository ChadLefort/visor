import type { GitAction, GitFileChange, GitStatus } from '@visor/shared/git';
import { Button, ToggleIconButton } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { GitCommitHorizontal, List, ListTree } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { ToggleButtonGroup } from 'react-aria-components';
import { useStore } from 'zustand';

import { ChangeList } from './ChangeList';
import { changesLayout } from './changes-layout';
import { ChangeTree } from './ChangeTree';
import type { GitSide } from './git-api';
import { GitEmpty } from './GitEmpty';

type LayoutToggleProps = { layout: 'tree' | 'list' };

const LayoutToggle: FC<LayoutToggleProps> = ({ layout }) => (
  <ToggleButtonGroup
    className="git-layout-toggle"
    aria-label="Show changes as"
    selectionMode="single"
    disallowEmptySelection
    selectedKeys={[layout]}
    onSelectionChange={(keys) => {
      const [key] = keys;

      if (key === 'tree' || key === 'list') changesLayout.setState({ layout: key });
    }}
  >
    <ToggleIconButton id="tree" label="As a tree">
      <ListTree size={15} />
    </ToggleIconButton>
    <ToggleIconButton id="list" label="As a list">
      <List size={15} />
    </ToggleIconButton>
  </ToggleButtonGroup>
);

export const ChangesBar: FC<{ leading?: ReactNode }> = ({ leading }) => {
  const { layout } = useStore(changesLayout);

  return (
    <div className="git-changes-bar" role="toolbar" aria-label="Changes view">
      {leading}
      <LayoutToggle layout={layout} />
    </div>
  );
};

type SideHeadingProps = {
  side: GitSide;
  count: number;
  run: (action: GitAction) => unknown;
  paths: string[];
};

const SideHeading: FC<SideHeadingProps> = ({ side, count, run, paths }) => (
  <div className="git-side-heading">
    <h3 id={`git-side-${side}`}>
      {side === 'staged' ? 'Staged' : 'Unstaged'} <span>{count}</span>
    </h3>
    {count > 0 && (
      <Button
        className="button button-quiet"
        onPress={() => run({ kind: side === 'staged' ? 'unstage' : 'stage', selection: { paths } })}
      >
        {side === 'staged' ? 'Unstage all' : 'Stage all'}
      </Button>
    )}
  </div>
);

type NoChangesProps = { children: ReactNode; onHistory?: () => void };

const NoChanges: FC<NoChangesProps> = ({ children, onHistory }) => (
  <GitEmpty icon={GitCommitHorizontal} title="No changes">
    <p>{children}</p>
    {onHistory && (
      <Button className="text-button" onPress={onHistory}>
        View history
      </Button>
    )}
  </GitEmpty>
);

type ScopeChangesProps = {
  compared: string;
  files: GitFileChange[];
  onOpen: (path: string) => void;
};

export const ScopeChanges: FC<ScopeChangesProps> = ({ compared, files, onOpen }) => {
  const { layout } = useStore(changesLayout);
  const status = { staged: [], unstaged: files };

  if (!files.length) return <NoChanges>Nothing differs, {compared.toLowerCase()}.</NoChanges>;

  return (
    <div className="git-changes" data-layout={layout} {...{ [VIM.pane]: true }}>
      {layout === 'tree' ? (
        <ChangeTree
          key={files.map((file) => file.path).join('\n')}
          status={status}
          compared
          onOpen={onOpen}
        />
      ) : (
        <ChangeList side="unstaged" status={status} label={compared} onOpen={onOpen} />
      )}
    </div>
  );
};

type ChangesTabProps = {
  status: GitStatus;
  run: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
  onHistory: () => void;
};

export const ChangesTab: FC<ChangesTabProps> = ({ status, run, onOpen, onHistory }) => {
  const { layout } = useStore(changesLayout);
  const paths = (side: GitSide) => status[side].map(({ path }) => path);

  if (!status.staged.length && !status.unstaged.length)
    return (
      <NoChanges onHistory={onHistory}>
        This checkout matches its last commit
        {status.head && <span className="mono"> {status.head.slice(0, 7)}</span>}.
      </NoChanges>
    );

  return (
    <div className="git-changes" data-layout={layout} {...{ [VIM.pane]: true }}>
      {layout === 'tree' ? (
        <ChangeTree
          key={[...paths('staged'), '|', ...paths('unstaged')].join('\n')}
          status={status}
          run={run}
          onOpen={onOpen}
        />
      ) : (
        <div className="git-change-lists">
          {(['staged', 'unstaged'] as const).map((side) => (
            <section key={side} aria-labelledby={`git-side-${side}`}>
              <SideHeading side={side} count={status[side].length} run={run} paths={paths(side)} />
              <ChangeList side={side} status={status} run={run} onOpen={onOpen} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
