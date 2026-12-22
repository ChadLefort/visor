import { pathsOffers, SIDE_NAMES } from '@visor/shared/git/change-offers';
import { shortCommit } from '@visor/shared/git/commit-ids';
import type { GitAction, GitFileChange, GitStatus } from '@visor/shared/git/git';
import { ToggleIconButton } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { GitCommitHorizontal, List, ListTree } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, Toolbar } from 'react-aria-components';
import type { Key, Selection } from 'react-aria-components';
import { useStore } from 'zustand';

import { isDoneResult } from './change-menu';
import { ChangeList } from './ChangeList';
import { changesLayout } from './changes-layout';
import { ChangeTree } from './ChangeTree';
import type { GitSide } from './git-api';
import { GitEmpty } from './GitEmpty';
import { SelectionBar } from './SelectionBar';

type LayoutToggleProps = { layout: 'tree' | 'list' };

const LayoutToggle: FC<LayoutToggleProps> = ({ layout }) => (
  <span className="git-layout-toggle" role="group" aria-label="Show changes as">
    <ToggleIconButton
      label="As a tree"
      isSelected={layout === 'tree'}
      onChange={() => changesLayout.setState({ layout: 'tree' })}
    >
      <ListTree size={15} />
    </ToggleIconButton>
    <ToggleIconButton
      label="As a list"
      isSelected={layout === 'list'}
      onChange={() => changesLayout.setState({ layout: 'list' })}
    >
      <List size={15} />
    </ToggleIconButton>
  </span>
);

export const ChangesBar: FC<{ leading?: ReactNode }> = ({ leading }) => {
  const { layout } = useStore(changesLayout);

  return (
    <Toolbar className="git-changes-bar" aria-label="Changes view">
      {leading}
      <LayoutToggle layout={layout} />
    </Toolbar>
  );
};

type SideHeadingProps = {
  side: GitSide;
  count: number;
  run: (action: GitAction) => unknown;
  paths: string[];
  bulk: boolean;
};

const SideHeading: FC<SideHeadingProps> = ({ side, count, run, paths, bulk }) => {
  const { stage } = pathsOffers(side, paths, 'all');

  return (
    <div className="git-side-heading">
      <h3 id={`git-side-${side}`}>
        {SIDE_NAMES[side]} <span>{count}</span>
      </h3>
      {count > 0 && !bulk && (
        <Button className="button button-quiet" onPress={() => run(stage.action)}>
          {stage.label}
        </Button>
      )}
    </div>
  );
};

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

type SideSelection = { side?: GitSide; keys: Set<Key>; opened: boolean };

const EMPTY_KEYS = new Set<Key>();
const NO_SELECTION: SideSelection = { keys: EMPTY_KEYS, opened: false };

const sideOfAction = (action: GitAction): GitSide | undefined => {
  if (action.kind === 'unstage') return 'staged';

  if (action.kind === 'stage' || action.kind === 'discard') return 'unstaged';
};

const dropActed = (state: SideSelection, action: GitAction): SideSelection => {
  const affected = sideOfAction(action);

  if (!affected || state.side !== affected || !('selection' in action)) return state;

  if (!('paths' in action.selection)) return state;

  const removed = new Set(action.selection.paths);
  const next = new Set([...state.keys].filter((path) => !removed.has(String(path))));

  if (next.size === state.keys.size) return state;

  return next.size === 0 ? NO_SELECTION : { ...state, keys: next };
};

const pruneSelection = (state: SideSelection, status: GitStatus): SideSelection => {
  if (!state.side || state.keys.size === 0) return state;

  const present = new Set(status[state.side].map(({ path }) => path));
  const next = new Set([...state.keys].filter((path) => present.has(String(path))));

  if (next.size === state.keys.size) return state;

  return next.size === 0 ? NO_SELECTION : { ...state, keys: next };
};

const visibleSelection = (state: SideSelection, side: GitSide, sidePaths: readonly string[]) => {
  if (state.side !== side || state.keys.size === 0) {
    return { keys: EMPTY_KEYS, paths: [] as string[], opened: false };
  }

  return {
    keys: state.keys,
    paths: sidePaths.filter((path) => state.keys.has(path)),
    opened: state.opened,
  };
};

const useListSelection = (status: GitStatus, run: (action: GitAction) => unknown) => {
  const [state, setState] = useState<SideSelection>(NO_SELECTION);
  const pruned = pruneSelection(state, status);

  if (pruned !== state) setState(pruned);

  const clear = () => setState(NO_SELECTION);

  const change = (side: GitSide, sidePaths: readonly string[], next: Selection) => {
    const keys = next === 'all' ? new Set<Key>(sidePaths) : next;

    setState(keys.size === 0 ? NO_SELECTION : { side, keys, opened: false });
  };

  const openRow = (side: GitSide, path: string) =>
    setState((current) => {
      const keys =
        current.side === side && current.keys.size === 1 && current.keys.has(path)
          ? current.keys
          : new Set<Key>([path]);

      return { side, keys, opened: true };
    });

  const runAction = async (action: GitAction) => {
    const result = await run(action);

    if (isDoneResult(result)) setState((current) => dropActed(current, action));

    return result;
  };

  return { state: pruned, clear, change, openRow, runAction };
};

type ChangesTabProps = {
  status: GitStatus;
  run: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
  onHistory: () => void;
};

export const ChangesTab: FC<ChangesTabProps> = ({ status, run, onOpen, onHistory }) => {
  const { layout } = useStore(changesLayout);
  const list = useListSelection(status, run);
  const paths = (side: GitSide) => status[side].map(({ path }) => path);

  if (!status.staged.length && !status.unstaged.length) {
    return (
      <NoChanges onHistory={onHistory}>
        This checkout matches its last commit
        {status.head && <span className="mono"> {shortCommit(status.head)}</span>}.
      </NoChanges>
    );
  }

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
          {(['staged', 'unstaged'] as const).map((side) => {
            const sidePaths = paths(side);
            const picked = visibleSelection(list.state, side, sidePaths);
            const bulk = !picked.opened && picked.paths.length > 1;

            return (
              <section key={side} aria-labelledby={`git-side-${side}`}>
                <SideHeading
                  side={side}
                  count={status[side].length}
                  run={list.runAction}
                  paths={sidePaths}
                  bulk={bulk}
                />
                {bulk && (
                  <SelectionBar
                    staged={side === 'staged' ? picked.paths : undefined}
                    unstaged={side === 'unstaged' ? picked.paths : undefined}
                    run={list.runAction}
                    onClear={list.clear}
                  />
                )}
                <ChangeList
                  side={side}
                  status={status}
                  run={list.runAction}
                  onOpen={onOpen}
                  selection={{
                    ...picked,
                    onChange: (next) => list.change(side, sidePaths, next),
                    onOpenRow: (path) => list.openRow(side, path),
                    onClear: list.clear,
                  }}
                />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
