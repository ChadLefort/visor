import type { CodeHighlight } from '@visor/shared/code/highlight';
import { useCommands } from '@visor/ui/commands/registry';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { editorKeyLook } from '@visor/ui/vim/key-looks';
import { useVimPreference } from '@visor/ui/vim/preference';
import { WhichKey } from '@visor/ui/vim/WhichKey';
import { useState } from 'react';
import type { FC } from 'react';

import { useEditorPane } from '../browser/editor-pane';
import { FileEditorComments } from '../comments/FileEditorComments';
import { FileReviewBar, FileReviewRegions } from '../review/FileReview';
import { Breadcrumbs } from '../symbols/Breadcrumbs';
import { useOutlineFeed } from '../symbols/outline';
import { nextEditorKeys } from '../vim/editor-keys';
import { fileEditorMenu } from './commands';
import { FilePreview } from './FilePreview';
import { FileStatusLine } from './FileStatusLine';
import { editorCommands } from './registered-commands';
import { SaveAsDialog } from './SaveAsDialog';
import type { FileEditorStatus, TextFile } from './session';
import { useFileEditor } from './useFileEditor';
import { useFilePreview } from './useFilePreview';

type FileEditorProps = {
  folder: string;
  file: TextFile;
  /** The file's colors from the server, so it opens in them; only read as it opens. */
  colors?: CodeHighlight;
  line?: number;
  /** With editing off, which leaves everything but changing the file. */
  readOnly?: boolean;
  autoFocus?: boolean;
  onCursor?: (line: number) => void;
};

const whichKeys = ({ pendingKeys }: FileEditorStatus) =>
  (pendingKeys ? nextEditorKeys(pendingKeys) : []).map(({ keys, label }) => ({
    id: keys,
    key: keys,
    label,
    look: editorKeyLook(label),
  }));

type FileEditorBodyProps = Pick<ReturnType<typeof useFileEditor>, 'host' | 'session'> & {
  preview: ReturnType<typeof useFilePreview>;
  vim: boolean;
  takeFocus?: boolean;
};

const FileEditorBody: FC<FileEditorBodyProps> = ({ host, session, preview, vim, takeFocus }) => {
  const openMenu = useContextMenu();

  return (
    <div className="file-editor-body">
      <div
        ref={host}
        className="file-editor-surface"
        role="region"
        aria-label={`Editing ${session.path}`}
        inert={preview.covered}
        onContextMenu={(event) => {
          const sections = fileEditorMenu(session, event.nativeEvent, vim);

          if (sections) openMenu?.(event, sections);
        }}
      />
      <FilePreview session={session} preview={preview} takeFocus={takeFocus} />
    </div>
  );
};

/** Visor's own editor for the Code view: edits, Vim keys and the theme's syntax colors. */
const FileEditor: FC<FileEditorProps> = ({ readOnly = false, ...props }) => {
  const vim = useVimPreference();
  const { theme } = useSyntaxTheme();

  const { host, session, status, save, overwrite, reload, compare } = useFileEditor({
    ...props,
    theme,
    vim,
    readOnly,
  });

  const { path } = props.file;
  const mode = status.prompt ?? status.mode;
  const pane = useEditorPane();
  // Rendering all of a big file would take far longer than opening it did.
  const preview = useFilePreview(session.large ? '' : path, status.commenting, pane.active);
  const [savingAs, setSavingAs] = useState(false);

  useCommands(
    pane.active
      ? editorCommands(session, status, { save, saveAs: () => setSavingAs(true) }, pane)
      : [],
  );
  useOutlineFeed(session);

  return (
    <div
      className="file-editor"
      {...{ [VIM.scope]: true, [VIM.editor]: vim ? mode : undefined }}
      data-file-editor
    >
      <Breadcrumbs path={path} />
      <FileReviewBar session={session} status={status} />
      <FileEditorBody
        host={host}
        session={session}
        preview={preview}
        vim={vim}
        takeFocus={props.autoFocus}
      />
      <FileEditorComments session={session} editing={status.commenting} />
      <FileReviewRegions session={session} status={status} />
      <WhichKey entries={whichKeys(status)} />
      <FileStatusLine
        session={session}
        status={status}
        vim={vim}
        folder={props.folder}
        preview={preview}
        save={save}
        overwrite={overwrite}
        reload={reload}
        compare={compare}
        pane={pane}
      />
      {savingAs && <SaveAsDialog session={session} onClose={() => setSavingAs(false)} />}
    </div>
  );
};

export default FileEditor;
