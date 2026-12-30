import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { FilePlus, FolderInput, FolderPlus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { TextField } from 'react-aria-components';

import { draftKey, isDraftDirty } from '../file-editor/drafts';
import { FinderOverlay } from '../finder/FinderParts';
import { filesIn, plainPath } from './paths';
import type { TreeActions } from './useTreeActions';
import '../finder/assets/finder.css';
import './assets/tree-dialogs.css';

type PathDialogProps = {
  title: string;
  icon: LucideIcon;
  action: string;
  start: string;
  pending: boolean;
  error: unknown;
  forDirectory?: boolean;
  onClose: () => void;
  onConfirm: (path: string) => void;
};

type PathPromptProps = {
  title: string;
  icon: LucideIcon;
  path: string;
  placeholder: string;
  onPath: (path: string) => void;
  onEnter: () => void;
};

const PathPrompt: FC<PathPromptProps> = ({
  title,
  icon: Icon,
  path,
  placeholder,
  onPath,
  onEnter,
}) => (
  <div className="finder-prompt field-ring">
    <TextField
      className="finder-search"
      aria-label={title}
      value={path}
      onChange={onPath}
      onKeyDown={(event) => {
        // React Aria keeps every key here by default, and Esc belongs to the dialog.
        if (event.key === 'Enter') onEnter();
        else event.continuePropagation();
      }}
    >
      <Icon size={17} aria-hidden="true" />
      <Input noPasswordManager autoFocus spellCheck={false} placeholder={placeholder} />
    </TextField>
    <span className="finder-count">{title}</span>
  </div>
);

export const PathDialog: FC<PathDialogProps> = ({
  title,
  icon: Icon,
  action,
  start,
  pending,
  error,
  forDirectory,
  onClose,
  onConfirm,
}) => {
  const [path, setPath] = useState(start);
  const typed = forDirectory ? plainPath(path.trim()) : path.trim();
  const ready = Boolean(typed) && !typed.endsWith('/') && path.trim() !== start && !pending;

  return (
    <FinderOverlay label={title} className="finder finder-compact tree-path" onClose={onClose}>
      <PathPrompt
        title={title}
        icon={Icon}
        path={path}
        placeholder={forDirectory ? 'src/folder' : 'src/folder/file.ts'}
        onPath={setPath}
        onEnter={() => {
          if (ready) onConfirm(typed);
        }}
      />
      {Boolean(error) && <p className="finder-error">{errorText(error)}</p>}
      <p className="finder-keys">
        <span>
          <kbd>↵</kbd> {pending ? 'Working…' : action}
        </span>
        <span>
          <kbd>esc</kbd> cancel
        </span>
      </p>
    </FinderOverlay>
  );
};

type TreeDialogsProps = { directory: string; paths: readonly string[]; actions: TreeActions };

type TrashDialogProps = TreeDialogsProps & { entries: readonly string[] };

const TrashDialog: FC<TrashDialogProps> = ({ directory, paths, actions, entries }) => {
  const { closeDialog, trash } = actions;
  const [only] = entries;
  const many = entries.length > 1 || only === undefined;
  const files = entries.flatMap((entry) => filesIn(paths, entry));
  const unsaved = files.some((path) => isDraftDirty(draftKey(directory, path)));

  return (
    <ConfirmDialog
      isOpen
      title={`Move ${many ? `${entries.length} items` : only} to the Trash?`}
      confirmLabel={unsaved ? 'Discard changes and move' : 'Move to Trash'}
      pendingLabel="Moving…"
      action={trash}
      onOpenChange={(open) => {
        if (!open) closeDialog();
      }}
      onConfirm={() => trash.mutate(entries)}
    >
      {files.length > entries.length && (
        <p>
          Everything in {many ? 'them' : 'it'} goes too, including {files.length} listed files.
        </p>
      )}
      {unsaved && (
        <p>{many ? 'They have' : 'It has'} changes you haven't saved, which won't be kept.</p>
      )}
    </ConfirmDialog>
  );
};

export const TreeDialogs: FC<TreeDialogsProps> = ({ directory, paths, actions }) => {
  const { dialog, closeDialog, create, createDirectory, move } = actions;

  if (dialog?.kind === 'new') {
    return (
      <PathDialog
        title="New file"
        icon={FilePlus}
        action="create"
        start={dialog.path}
        pending={create.isPending}
        error={create.error}
        onClose={closeDialog}
        onConfirm={(path) => create.mutate(path)}
      />
    );
  }

  if (dialog?.kind === 'new-folder') {
    return (
      <PathDialog
        title="New directory"
        icon={FolderPlus}
        action="create"
        start={dialog.path}
        pending={createDirectory.isPending}
        error={createDirectory.error}
        forDirectory
        onClose={closeDialog}
        onConfirm={(path) => createDirectory.mutate(path)}
      />
    );
  }

  if (dialog?.kind === 'move') {
    return (
      <PathDialog
        title={`Move ${dialog.from}`}
        icon={FolderInput}
        action="move"
        start={dialog.to}
        pending={move.isPending}
        error={move.error}
        onClose={closeDialog}
        onConfirm={(to) => move.mutate({ from: dialog.from, to })}
      />
    );
  }

  if (dialog?.kind !== 'trash') return null;

  return (
    <TrashDialog directory={directory} paths={paths} actions={actions} entries={dialog.paths} />
  );
};
