import { runCommand } from '@visor/ui/commands/registry';
import { IconButton } from '@visor/ui/controls/controls';
import { VimMode } from '@visor/ui/vim/VimMode';
import { ListTree, MessageSquarePlus, SquareTerminal, X } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';
import { useStore } from 'zustand';

import type { EditorPane } from '../browser/editor-pane';
import { commentOnFile } from '../comments/file-comments';
import { OpenInEditor } from '../open-in/OpenInEditor';
import { editorSettings } from '../settings/store';
import { CLOSE_PANE, CODE_TERMINAL_PANE, SYMBOL_MAP } from '../tab-commands';
import { undoFileEdits } from './file-undo';
import { PreviewToggle } from './FilePreview';
import type { FileEditorStatus, FileSession } from './session';
import { languageName } from './status';
import type { useFileEditor } from './useFileEditor';
import type { useFilePreview } from './useFilePreview';
import { useViewPreference } from './view-preferences';

type EditorProps = { editor: ReturnType<typeof useFileEditor> };

const FileConflict: FC<EditorProps> = ({ editor: { overwrite, reload, compare } }) => (
  <span className="file-editor-conflict" role="alert">
    Changed on disk.
    <Button className="button button-quiet" onPress={overwrite}>
      Overwrite
    </Button>
    <Button className="button button-quiet" onPress={reload}>
      Reload
    </Button>
    <Button className="button button-quiet" onPress={compare}>
      Compare
    </Button>
  </span>
);

const StatusPosition: FC<{ status: FileEditorStatus }> = ({ status }) => {
  const { saving, message, selected, total, line, column } = status;

  if (saving) return 'Saving…';

  if (message) return message;

  return (
    <>
      {selected ?? <span className="code-status-total">{total} lines · </span>}
      {selected && ' · '}
      Ln {line}, Col {column}
    </>
  );
};

const lineEndingText = ({ crlf, mixedEndings }: FileSession) => {
  if (mixedEndings) return 'Mixed';

  return crlf ? 'CRLF' : 'LF';
};

type PaneButtonsProps = { pane: EditorPane };

const PaneButtons: FC<PaneButtonsProps> = ({ pane }) => (
  <>
    {pane.terminal && (
      <IconButton label="Terminal beside the file" onPress={() => runCommand(CODE_TERMINAL_PANE)}>
        <SquareTerminal size={15} aria-hidden="true" />
      </IconButton>
    )}
    {pane.split && (
      <IconButton label="Close this pane" onPress={() => runCommand(CLOSE_PANE)}>
        <X size={15} aria-hidden="true" />
      </IconButton>
    )}
  </>
);

const SaveProblems: FC<EditorProps> = ({ editor }) => (
  <>
    {editor.status.error && (
      <span className="file-editor-error" role="alert">
        {editor.status.error}
      </span>
    )}
    {editor.status.changedOnDisk && editor.status.review?.mode !== 'compare' && (
      <FileConflict editor={editor} />
    )}
  </>
);

const SaveStatus: FC<EditorProps> = ({ editor }) => {
  const { session, status, save } = editor;
  const { readOnly } = session;
  const autosave = useStore(editorSettings, (state) => state.autosave);
  const quiet = autosave === 'delay' && !readOnly && !status.error && !status.changedOnDisk;

  return (
    <>
      {readOnly && (
        <span className="file-editor-read-only">
          {session.large ? 'Too big to edit' : 'Read-only'}
        </span>
      )}
      {status.dirty && !quiet && <span className="file-editor-dirty">Unsaved</span>}
      {status.dirty && !readOnly && !quiet && (
        <Button className="button button-quiet" isDisabled={status.saving} onPress={save}>
          Save
        </Button>
      )}
      {status.fileUndo && !readOnly && (
        <Button
          className="button button-quiet"
          aria-label="Undo that change in every file"
          onPress={() => {
            void undoFileEdits(session);
            session.view?.focus();
          }}
        >
          Undo
        </Button>
      )}
      <SaveProblems editor={editor} />
    </>
  );
};

type SymbolMapToggleProps = { session: FileSession };

const SymbolMapToggle: FC<SymbolMapToggleProps> = ({ session }) => {
  const open = useViewPreference('symbolMap');

  return (
    <IconButton
      className="symbol-map-toggle"
      label={open ? 'Hide symbols' : 'Show symbols'}
      aria-pressed={open}
      onPress={() => {
        runCommand(SYMBOL_MAP);
        session.view?.focus();
      }}
    >
      <ListTree size={15} aria-hidden="true" />
    </IconButton>
  );
};

type FileStatusLineProps = EditorProps & {
  pane: EditorPane;
  vim: boolean;
  folder: string;
  preview: ReturnType<typeof useFilePreview>;
};

export const FileStatusLine: FC<FileStatusLineProps> = ({
  editor,
  vim,
  folder: directory,
  preview,
  pane,
}) => {
  const { session, status } = editor;

  return (
    <div className="code-status">
      {vim && <VimMode mode={status.prompt ?? status.mode} />}
      <span className="code-status-path">{session.path}</span>
      <PreviewToggle preview={preview} />
      {!session.native && (
        <IconButton label="Comment on this file" onPress={() => commentOnFile(session)}>
          <MessageSquarePlus size={15} aria-hidden="true" />
        </IconButton>
      )}
      <OpenInEditor external compact folder={directory} path={session.path} line={status.line} />
      <SymbolMapToggle session={session} />
      <PaneButtons pane={pane} />
      <SaveStatus editor={editor} />
      <span className="code-status-facts">
        <span>{languageName(session.path)}</span>
        <span>{status.indent}</span>
        <span>{lineEndingText(session)}</span>
        {/* oxlint-disable-next-line unicorn/text-encoding-identifier-case -- The encoding's name as the owner reads it. */}
        <span>{session.encoding ?? 'UTF-8'}</span>
      </span>
      <span className="code-status-position">
        <StatusPosition status={status} />
      </span>
    </div>
  );
};
