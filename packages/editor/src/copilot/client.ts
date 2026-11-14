// No package fits: codemirror-copilot is unmaintained and asks its own backend, and
// @valtown/codemirror-codeium only talks to Codeium. Copilot's own server does the hard part, so
// this is just ghost text over the language server connection Visor already has.
import { completionStatus } from '@codemirror/autocomplete';
import { indentUnit, language } from '@codemirror/language';
import type { LSPClient } from '@codemirror/lsp-client';
import { ChangeSet, Prec } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { getCM } from '@replit/codemirror-vim';
import { Debouncer } from '@tanstack/pacer/debouncer';
import {
  CopilotStatusSchema,
  type CopilotSuggestion,
  CopilotSuggestionsSchema,
  CopilotTakenSchema,
} from '@visor/shared/code/copilot';
import { matchesAction } from '@visor/ui/keys/keymap';

import { stillAt } from '../lsp/file-editor-lsp';
import { lspLanguage } from '../lsp/language';
import { placeOf } from '../lsp/position';
import { requestResult } from '../lsp/session-client';
import { holdLspClient } from '../lsp/sessions';
import { fileUri } from '../lsp/uri';
import { fileWorkspaceOf } from '../lsp/workspace';
import { editorSettings } from '../settings/store';
import { isInserting } from '../vim/setup';
import { cursorAt, type Ghost, ghostField, ghostFor, nextWord, showGhost } from './ghost';
import { noteCopilotStatus } from './status';

// Long enough that a run of keys asks once, short enough to show while the owner's thinking.
const ASK_DELAY_MS = 150;

// An automatic ask, as opposed to one the owner made.
const AUTOMATIC = 2;

type FileArg = { client: LSPClient; uri: string; path: string };

// What it knows the file as. Copilot suggests for any file, so one no language server knows goes by
// its syntax's name, or its extension.
const languageIdOf = (view: EditorView, path: string) =>
  lspLanguage(path) ??
  view.state.facet(language)?.name.toLowerCase() ??
  /\.(\w+)$/.exec(path)?.[1] ??
  'plaintext';

// Just the command and its id, without its title, which is all the backend lets through.
const takenOf = ({ command }: CopilotSuggestion) => {
  const taken = CopilotTakenSchema.safeParse(
    command && { command: command.command, arguments: command.arguments },
  );

  return taken.success ? taken.data : undefined;
};

// Only while typing: in Vim, that's insert mode.
const typing = (view: EditorView) => !getCM(view) || isInserting();

/**
 * One file as Copilot sees it: its edits, which the language server's own plugin can't share, its
 * focus, and asking for what comes next after a pause in typing.
 */
class CopilotFile {
  unsyncedChanges: ChangeSet;
  askLater = new Debouncer(() => void this.ask(), { wait: ASK_DELAY_MS });
  turn = 0;
  asking?: object;

  constructor(
    readonly view: EditorView,
    readonly file: FileArg,
  ) {
    this.unsyncedChanges = ChangeSet.empty(view.state.doc.length);
    file.client.workspace.openFile(file.uri, languageIdOf(view, file.path), view);
    getCM(view)?.on('vim-mode-change', this.onMode);

    if (view.hasFocus) this.focused();
  }

  onMode = ({ mode }: { mode: string }) => {
    if (mode !== 'insert') dismiss(this.view);
  };

  update(update: ViewUpdate) {
    if (update.docChanged) this.unsyncedChanges = this.unsyncedChanges.compose(update.changes);

    if (update.docChanged || update.selectionSet) this.cancel();

    const typed = update.transactions.some(
      (transaction) => transaction.isUserEvent('input.type') || transaction.isUserEvent('delete'),
    );

    if (typed && !update.state.field(ghostField, false)) this.askLater.maybeExecute();
  }

  /** For the workspace, once the server has these edits. */
  clear() {
    this.unsyncedChanges = ChangeSet.empty(this.view.state.doc.length);
  }

  focused() {
    this.file.client.notification('textDocument/didFocus', {
      textDocument: { uri: this.file.uri },
    });
  }

  cancel() {
    this.turn += 1;
    this.askLater.cancel();

    if (this.asking) this.file.client.cancelRequest(this.asking);

    this.asking = undefined;
  }

  async ask() {
    const { view } = this;
    const { state } = view;
    const { main } = state.selection;

    if (!editorSettings.getState().copilot || !view.hasFocus || !typing(view)) return;

    if (state.selection.ranges.length > 1 || !main.empty) return;

    const { client, uri } = this.file;

    client.sync();

    const version = client.workspace.getFile(uri)?.version;

    if (version === undefined) return;

    const { doc } = state;
    const head = main.head;
    const turn = ++this.turn;

    const params = {
      textDocument: { uri, version },
      position: placeOf(doc, head),
      context: { triggerKind: AUTOMATIC },
      formattingOptions: {
        tabSize: state.tabSize,
        insertSpaces: !state.facet(indentUnit).includes('\t'),
      },
    };

    this.asking = params;

    const reply = await requestResult<typeof params, unknown>(
      client,
      'textDocument/inlineCompletion',
      params,
    );

    if (this.asking === params) this.asking = undefined;

    if (turn !== this.turn || !stillAt(view, doc, head) || !typing(view)) return;

    if (!reply.ok || !cursorAt(view.state.selection, head)) return;

    const found = CopilotSuggestionsSchema.safeParse(reply.value);

    const ghost = found.success
      ? found.data.items.map((item) => ghostFor(doc, item, head)).find(Boolean)
      : undefined;

    if (!ghost) return;

    view.dispatch({ effects: showGhost.of(ghost) });

    const taken = takenOf(ghost.item);

    if (taken) client.notification('textDocument/didShowCompletion', { item: { command: taken } });
  }

  /** Tells Copilot what was taken: all of it, or this much from the suggestion's start. */
  report(ghost: Ghost, length?: number) {
    const taken = takenOf(ghost.item);

    if (!taken) return;

    const { client } = this.file;

    if (length === undefined) void requestResult(client, 'workspace/executeCommand', taken);
    else
      client.notification('textDocument/didPartiallyAcceptCompletion', {
        item: { command: taken },
        acceptedLength: length,
      });
  }

  destroy() {
    this.cancel();
    getCM(this.view)?.off('vim-mode-change', this.onMode);
    this.file.client.workspace.closeFile(this.file.uri, this.view);
  }
}

const copilotFile = ViewPlugin.fromClass(CopilotFile);

const dismiss = (view: EditorView) => {
  if (view.state.field(ghostField, false)) view.dispatch({ effects: showGhost.of(null) });
};

const take = (view: EditorView, ghost: Ghost, part: string) => {
  const whole = part === ghost.rest;

  view.dispatch({
    changes: { from: ghost.at, to: whole ? ghost.to : ghost.at, insert: part },
    selection: { anchor: ghost.at + part.length },
    effects: whole ? showGhost.of(null) : [],
    userEvent: 'input.complete',
    scrollIntoView: true,
  });
  view.plugin(copilotFile)?.report(ghost, whole ? undefined : ghost.at - ghost.from + part.length);
};

// Before Vim's keys, and only while a suggestion shows, so Tab indents and Escape leaves insert mode
// as ever otherwise. An open menu keeps Tab and Escape, as LazyVim's does: the next Escape, or Vim
// leaving insert mode, takes the suggestion away.
const ghostKeys = Prec.highest(
  EditorView.domEventHandlers({
    keydown: (event, view) => {
      const ghost = view.state.field(ghostField, false);

      if (!ghost) return false;

      const menu = completionStatus(view.state) !== null;

      if (event.key === 'Escape') {
        if (menu) return false;

        dismiss(view);

        // Vim's own Escape still leaves insert mode. Without Vim, that's all it does.
        if (getCM(view)) return false;

        event.stopPropagation();

        return true;
      }

      // A selection, or more than one cursor, keeps Tab for indenting.
      if (!cursorAt(view.state.selection, ghost.at)) return false;

      let part: string | undefined;

      if (!menu && matchesAction(event, 'editor.accept-suggestion')) part = ghost.rest;
      else if (matchesAction(event, 'editor.accept-suggestion-word')) part = nextWord(ghost.rest);

      if (part === undefined) return false;

      event.preventDefault();
      take(view, ghost, part);

      return true;
    },
    focus: (_event, view) => {
      view.plugin(copilotFile)?.focused();

      return false;
    },
    blur: (_event, view) => {
      dismiss(view);

      return false;
    },
  }),
);

export const copilotExtension = (client: LSPClient, folder: string, path: string) => [
  copilotFile.of({ client, uri: fileUri(folder, path), path }),
  ghostField,
  ghostKeys,
  EditorView.theme({ '.cm-copilot-ghost': { color: 'var(--dim)', whiteSpace: 'pre' } }),
];

/**
 * Copilot for this folder, started if it isn't running. It stops a minute after `release`, as a
 * language server does, and `onStopped` hears if the backend ends it or it isn't installed.
 */
export const holdCopilot = (folder: string, onStopped: () => void) =>
  holdLspClient(folder, onStopped, 'copilot', {
    workspace: fileWorkspaceOf((view) => view.plugin(copilotFile)),
    extensions: [],
    notificationHandlers: {
      didChangeStatus: (_client, params: unknown) => {
        const status = CopilotStatusSchema.safeParse(params);

        if (status.success) noteCopilotStatus(folder, status.data);

        return true;
      },
    },
  });
