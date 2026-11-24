import { FileTypeIcon } from '@visor/editor/tree/FileTypeIcon';
import type { GitAction, GitFileChange, GitStatus } from '@visor/shared/git';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button, IconButton } from '@visor/ui/controls';
import { FileDiff, Minus, Plus, Undo2 } from 'lucide-react';
import type { FC } from 'react';
import { GridList, GridListItem } from 'react-aria-components';

import { CHANGE_LETTERS, changeMenu, lineCounts } from './change-menu';
import type { GitSide } from './git-api';

type ChangeRowProps = {
  side: GitSide;
  change: GitFileChange;
  /** Left out where the files only compare, with nothing to stage. */
  run?: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
};

const ChangeRow: FC<ChangeRowProps> = ({ side, change, run, onOpen }) => {
  const name = change.path.split('/').at(-1);
  const folder = change.path.split('/').slice(0, -1).join('/');
  const selection = { paths: [change.path] };

  return (
    <>
      <FileTypeIcon path={change.path} />
      <span className="git-change-name" data-change={change.change}>
        {name}
        {folder && <small>{folder}</small>}
      </span>
      {run && (
        <span className="git-change-actions">
          {side === 'unstaged' && (
            <IconButton
              label={`Discard changes to ${change.path}`}
              onPress={() => run({ kind: 'discard', selection })}
            >
              <Undo2 size={14} />
            </IconButton>
          )}
          <IconButton
            label={`Open the diff of ${change.path}`}
            onPress={() => onOpen(change.path, side)}
          >
            <FileDiff size={14} />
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
            {side === 'unstaged' ? 'Stage' : 'Unstage'}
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
  /** Left out where the files only compare, with nothing to stage. */
  run?: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
  label?: string;
};

/** One side's files, a row each with its folder after its name, and its actions on hover. */
export const ChangeList: FC<ChangeListProps> = ({ side, status, run, onOpen, label }) => {
  const openMenu = useContextMenu();

  return (
    <GridList
      aria-label={label ?? (side === 'staged' ? 'Staged files' : 'Unstaged files')}
      className="git-change-list"
      items={status[side].map((change) => ({ id: change.path, change }))}
      onAction={(path) => onOpen(String(path), side)}
    >
      {({ change }) => (
        <GridListItem
          textValue={change.path}
          className="git-change-row"
          data-context-menu
          onContextMenu={(event) =>
            openMenu?.(
              event,
              changeMenu(
                { side, paths: [change.path], file: change.path, path: change.path },
                onOpen,
                run,
              ),
            )
          }
        >
          <ChangeRow side={side} change={change} run={run} onOpen={onOpen} />
        </GridListItem>
      )}
    </GridList>
  );
};
