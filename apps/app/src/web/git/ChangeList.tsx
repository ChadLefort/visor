import { FileTypeIcon } from '@visor/editor/tree/FileTypeIcon';
import { CHANGE_LETTERS } from '@visor/shared/git/git';
import type { GitAction, GitFileChange, GitStatus } from '@visor/shared/git/git';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { IconButton } from '@visor/ui/controls/controls';
import { FileDiff, FileText, Minus, Plus, Undo2 } from 'lucide-react';
import type { FC } from 'react';
import { Button, GridList, GridListItem } from 'react-aria-components';
import type { Selection } from 'react-aria-components';

import { changeMenu, lineCounts } from './change-menu';
import type { GitSide } from './git-api';

type ChangeListSelection = {
  keys: Selection;
  paths: readonly string[];
  opened: boolean;
  onChange: (keys: Selection) => void;
  onOpenRow: (path: string) => void;
  onClear: () => void;
};

type ChangeRowProps = {
  side: GitSide;
  change: GitFileChange;
  selectedPaths: readonly string[];
  run?: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
};

const ChangeRow: FC<ChangeRowProps> = ({ side, change, selectedPaths, run, onOpen }) => {
  const name = change.path.split('/').at(-1);
  const directory = change.path.split('/').slice(0, -1).join('/');
  const bulk = selectedPaths.length > 1 && selectedPaths.includes(change.path);
  const paths = bulk ? [...selectedPaths] : [change.path];
  const selection = { paths };
  const untracked = side === 'unstaged' && change.change === 'untracked';
  const stageLabel = side === 'unstaged' ? 'Stage' : 'Unstage';

  return (
    <>
      <FileTypeIcon path={change.path} />
      <span className="git-change-name" data-change={change.change}>
        {name}
        {directory && <small>{directory}</small>}
      </span>
      {run && (
        <span className="git-change-actions">
          {side === 'unstaged' && (
            <IconButton
              label={
                bulk
                  ? `Discard changes to ${paths.length} files`
                  : `Discard changes to ${change.path}`
              }
              onPress={() => run({ kind: 'discard', selection })}
            >
              <Undo2 size={14} />
            </IconButton>
          )}
          <IconButton
            label={untracked ? `View ${change.path}` : `Open the diff of ${change.path}`}
            onPress={() => onOpen(change.path, side)}
          >
            {untracked ? <FileText size={14} /> : <FileDiff size={14} />}
          </IconButton>
          <Button
            className="button git-change-stage"
            onPress={() => run({ kind: side === 'unstaged' ? 'stage' : 'unstage', selection })}
          >
            {side === 'unstaged' ? (
              <Plus size={13} aria-hidden="true" />
            ) : (
              <Minus size={13} aria-hidden="true" />
            )}
            {bulk ? `${stageLabel} ${paths.length}` : stageLabel}
          </Button>
        </span>
      )}
      <span className="git-change-counts">{lineCounts(change)}</span>
      <span className="git-change-letter" data-change={change.change}>
        {CHANGE_LETTERS[change.change]}
      </span>
    </>
  );
};

type ChangeListProps = {
  side: GitSide;
  status: Pick<GitStatus, 'staged' | 'unstaged'>;
  run?: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
  label?: string;
  selection?: ChangeListSelection;
};

const menuForRow = (
  side: GitSide,
  change: GitFileChange,
  selection: ChangeListSelection | undefined,
  onOpen: (path: string, side: GitSide) => void,
  run?: (action: GitAction) => unknown,
) => {
  const active = selection && !selection.opened ? selection.paths : [];
  const included = active.includes(change.path);

  if (selection && active.length > 0 && !included) selection.onClear();

  if (included && active.length > 1) {
    return changeMenu({ side, paths: [...active], multiple: true }, onOpen, run);
  }

  return changeMenu(
    {
      side,
      paths: [change.path],
      file: change.path,
      path: change.path,
      untracked: side === 'unstaged' && change.change === 'untracked',
    },
    onOpen,
    run,
  );
};

const EMPTY_PATHS: readonly string[] = [];

export const ChangeList: FC<ChangeListProps> = ({
  side,
  status,
  run,
  onOpen,
  label,
  selection,
}) => {
  const openMenu = useContextMenu();
  const activePaths = selection && !selection.opened ? selection.paths : EMPTY_PATHS;

  return (
    <GridList
      aria-label={label ?? (side === 'staged' ? 'Staged files' : 'Unstaged files')}
      className="git-change-list"
      data-opened={selection?.opened || undefined}
      selectionMode={selection ? 'multiple' : 'none'}
      selectionBehavior={selection ? 'replace' : undefined}
      selectedKeys={selection?.keys}
      onSelectionChange={selection?.onChange}
      escapeKeyBehavior={activePaths.length > 0 ? 'clearSelection' : 'none'}
      disallowTypeAhead
      onAction={(path) => onOpen(String(path), side)}
    >
      {status[side].map((change) => (
        <GridListItem
          key={change.path}
          id={change.path}
          textValue={change.path}
          className="git-change-row"
          data-context-menu
          onPress={
            selection
              ? (event) => {
                  if (
                    event.pointerType !== 'mouse' ||
                    event.shiftKey ||
                    event.ctrlKey ||
                    event.metaKey
                  ) {
                    return;
                  }

                  selection.onOpenRow(change.path);
                  onOpen(change.path, side);
                }
              : undefined
          }
          onContextMenu={(event) =>
            openMenu?.(event, menuForRow(side, change, selection, onOpen, run))
          }
        >
          <ChangeRow
            side={side}
            change={change}
            selectedPaths={activePaths}
            run={run}
            onOpen={onOpen}
          />
        </GridListItem>
      ))}
    </GridList>
  );
};
