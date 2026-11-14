import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Input } from '@visor/ui/controls';
import { FilePlus, FolderInput, FolderPlus, type LucideIcon } from 'lucide-react';
import { type FC, useState } from 'react';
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
  /** It names a folder, so a slash on the end is only a way of saying so. */
  forFolder?: boolean;
  onClose: () => void;
  onConfirm: (path: string) => void;
};

type PathPromptProps = {
  title: string;
  icon: LucideIcon;
  path: string;
  onPath: (path: string) => void;
  onEnter: () => void;
};

const PathPrompt: FC<PathPromptProps> = ({ title, icon: Icon, path, onPath, onEnter }) => (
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
      <Input noPasswordManager autoFocus spellCheck={false} placeholder="src/folder/file.ts" />
    </TextField>
    <span className="finder-count">{title}</span>
  </div>
);

// The finder's prompt, since this is one more thing to type a path into. A whole path, so a new file
// can bring its folders and a move can go anywhere.
export const PathDialog: FC<PathDialogProps> = ({
  title,
  icon: Icon,
  action,
  start,
  pending,
  error,
  forFolder,
  onClose,
  onConfirm,
}) => {
  const [path, setPath] = useState(start);
  const typed = forFolder ? plainPath(path.trim()) : path.trim();
  const ready = Boolean(typed) && !typed.endsWith('/') && path.trim() !== start && !pending;

  return (
    <FinderOverlay label={title} className="finder finder-compact tree-path" onClose={onClose}>
      <PathPrompt
        title={title}
        icon={Icon}
        path={path}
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

type TreeDialogsProps = { folder: string; paths: readonly string[]; actions: TreeActions };

type TrashDialogProps = TreeDialogsProps & { entries: readonly string[] };

const TrashDialog: FC<TrashDialogProps> = ({ folder, paths, actions, entries }) => {
  const { closeDialog, trash } = actions;
  const [only] = entries;
  const many = entries.length > 1 || only === undefined;
  const files = entries.flatMap((entry) => filesIn(paths, entry));
  const unsaved = files.some((path) => isDraftDirty(draftKey(folder, path)));

  return (
    <ConfirmDialog
      isOpen
      title={`Move ${many ? `${entries.length} items` : only} to the Trash?`}
      confirmLabel={unsaved ? 'Discard changes and move' : 'Move to Trash'}
      pendingLabel="Moving…"
      pending={trash.isPending}
      error={trash.error}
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

export const TreeDialogs: FC<TreeDialogsProps> = ({ folder, paths, actions }) => {
  const { dialog, closeDialog, create, createFolder, move } = actions;

  if (dialog?.kind === 'new')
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

  if (dialog?.kind === 'new-folder')
    return (
      <PathDialog
        title="New folder"
        icon={FolderPlus}
        action="create"
        start={dialog.path}
        pending={createFolder.isPending}
        error={createFolder.error}
        forFolder
        onClose={closeDialog}
        onConfirm={(path) => createFolder.mutate(path)}
      />
    );

  if (dialog?.kind === 'move')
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

  if (dialog?.kind !== 'trash') return null;

  return <TrashDialog folder={folder} paths={paths} actions={actions} entries={dialog.paths} />;
};
