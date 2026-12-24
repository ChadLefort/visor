import { completionStatus } from '@codemirror/autocomplete';
import { foldedRanges } from '@codemirror/language';
import { Text, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeEditorConfig, CodeFile } from '@visor/shared/code/code';
import { ApiError, errorText } from '@visor/ui/api';
import { matchesAction } from '@visor/ui/keys/keymap';
import type { VimModeName } from '@visor/ui/vim/vim-modes';

import { selectedLines } from '../comments/comments';
import {
  addLines,
  addSelection,
  askOrOpenBox,
  followEdits,
  placeComments,
  startComment,
} from '../comments/file-comments';
import { subscribeSnippets } from '../comments/snippets';
import { connectCopilot } from '../copilot/connect';
import { splitLines } from '../git/lines';
import { followHead, refreshHead } from '../git/markers';
import type { NativeComments } from '../host';
import { createIdleReconnect } from '../idle-reconnect';
import { lspLanguage, lspServerOf } from '../lsp/language';
import { explainNoServer } from '../lsp/status';
import { fileUri } from '../lsp/uri';
import { createCodeFile, readCodeEditorConfig, saveCodeFile } from '../queries';
import { isOwnWrite, writeBaseline } from '../review/baselines';
import { changedBy, reviewChanges } from '../review/changes';
import { baselineOf, ownSaveEffect, reviewOf, reviewStatus, setReview } from '../review/field';
import type { ReviewStatus } from '../review/field';
import { editorSettings } from '../settings/store';
import { moveTabFiles } from '../tabs/code-tabs';
import type { PendingKeys } from '../vim/editor-keys';
import { connectVim, quitPane } from '../vim/file-editor-vim';
import type { VimPrompt } from '../vim/prompt';
import { autosaveReadiness, startAutosave } from './autosave';
import {
  discardDraft,
  draftKey,
  keepDraft,
  keepSavedDraft,
  readDraft,
  reopenDraft,
  setDraftDirty,
  setDraftReviewing,
} from './drafts';
import type { FileUndo } from './drafts';
import type { FileAccess } from './file-edits';
import type { EditorNavigation } from './file-opener';
import { syntaxSource } from './file-syntax';
import type { SyntaxSeed } from './file-syntax';
import { indentCompartment, SAMPLE_LINES } from './indent';
import {
  enteredFile,
  jumpBack,
  jumpForward,
  leftFile,
  recordJump,
  sameJump,
  setWalking,
} from './jumps';
import type { Jump } from './jumps';
import { noteLanguageSeen, subscribeLanguageSettings } from './language-settings';
import { lineChanges } from './line-changes';
import { fileText, hasMixedEndings, usesCrlf } from './line-endings';
import { formatsIn, indentFor } from './per-language';
import { writeNewFile } from './save-as';
import {
  applyReadOnly,
  copilotFeatures,
  editingMode,
  fileEditorState,
  followViewOptions,
  fromDisk,
  loadLanguage,
  lspFeatures,
  resetHistory,
  showSyntax,
  viewHandlers,
} from './setup';
import type { JumpDirection } from './setup';
import { cursorPlace, indentText, languageName, selectionText } from './status';
import { bothPanes, isFromTwin, joinTwin, leaveTwin, passToTwin, stateFromTwin } from './twin';

export type TextFile = Extract<CodeFile, { text: string }>;

export type FileEditorStatus = {
  line: number;
  column: number;
  total: number;
  selected?: string;
  indent?: string;
  dirty: boolean;
  mode: VimModeName;
  prompt?: VimPrompt;
  pendingKeys?: PendingKeys;
  commenting?: { id: string; first: number; last: number; note: string; whole?: true };
  changedOnDisk: boolean;
  review?: ReviewStatus;
  gone?: boolean;
  saving: boolean;
  message?: string;
  error?: string;
  fileUndo?: boolean;
};

export type SessionEvents = {
  onCursor?: (line: number) => void;
  onSaved: (saved: TextFile) => void;
};

export type CommentDraft = {
  folder: string;
  path: string;
  first: number;
  last: number;
  text: string;
  note: string;
  whole?: true;
};

export type SessionAgent = {
  target: () => string | undefined;
  ask: (question: string, key?: string) => Promise<string>;
  sendComments: (key?: string) => Promise<string>;
  startChat: (question: string) => Promise<string>;
  diffKey: () => string | undefined;
  running: () => string | undefined;
};

export type SessionOptions = {
  folder: string;
  file: TextFile;
  seed?: SyntaxSeed;
  line?: number;
  theme: SyntaxTheme;
  vim: boolean;
  readOnly: boolean;
  agent: SessionAgent;
  native?: NativeComments;
  navigation: EditorNavigation;
  files: FileAccess;
  refreshTree: () => Promise<unknown>;
};

export type FileSession = {
  publish: (change: Partial<FileEditorStatus>) => void;
  announce: (message: string) => void;
  key: string;
  folder: string;
  path: string;
  initialText: string;
  seed?: SyntaxSeed;
  crlf: boolean;
  saved: Text;
  revision: string;
  line?: number;
  theme: SyntaxTheme;
  vim: boolean;
  readOnly: boolean;
  refused?: string;
  large: boolean;
  encoding?: string;
  agent: SessionAgent;
  native?: NativeComments;
  navigation: EditorNavigation;
  files: FileAccess;
  refreshTree: SessionOptions['refreshTree'];
  watching?: boolean;
  comparing?: TextFile;
  commentHosts: Map<string, HTMLElement>;
  agentLines: Map<string, number>;
  startServer?: () => Promise<void>;
  writing?: string;
  replacing?: boolean;
  mixedEndings: boolean;
  editorConfig?: CodeEditorConfig;
  languageLoaded?: boolean;
  fileUndo?: FileUndo;
  noteEdit?: () => void;
  onSaved?: SessionEvents['onSaved'];
  view?: EditorView;
  twin?: FileSession;
  status: FileEditorStatus;
  listeners: Set<() => void>;
};

const showing = new Map<string, FileSession>();

export const documentOf = (text: string) => Text.of(splitLines(text));

const initialStatus = (draft: ReturnType<typeof readDraft>): FileEditorStatus => ({
  line: 1,
  column: 1,
  total: 1,
  dirty: false,
  mode: 'normal',
  changedOnDisk: false,
  saving: false,
  fileUndo: Boolean(draft?.fileUndo),
  ...(draft?.gone ? { gone: true } : {}),
  ...(draft?.commenting ? { commenting: draft.commenting } : {}),
});

export const createFileSession = ({
  folder: directory,
  file,
  seed,
  line,
  theme,
  vim,
  readOnly,
  agent,
  native,
  navigation,
  files,
  refreshTree,
}: SessionOptions): FileSession => {
  const key = draftKey(directory, file.path);
  const draft = readDraft(key);
  const large = Boolean(file.large);

  const session: FileSession = {
    key,
    folder: directory,
    path: file.path,
    initialText: file.text,
    ...(seed ? { seed } : {}),
    crlf: usesCrlf(file.text),
    mixedEndings: hasMixedEndings(file.text),
    saved: draft?.saved ?? documentOf(file.text),
    revision: draft?.revision ?? file.revision,
    line,
    theme,
    vim,
    readOnly: readOnly || Boolean(file.refused),
    large,
    ...(file.refused ? { refused: file.refused } : {}),
    ...(file.encoding ? { encoding: file.encoding } : {}),
    agent,
    ...(native ? { native } : {}),
    navigation,
    files,
    refreshTree,
    commentHosts: new Map(),
    agentLines: new Map(),
    fileUndo: draft?.fileUndo,
    comparing: draft?.comparing,
    status: initialStatus(draft),
    listeners: new Set(),
    publish: (change) => {
      session.status = { ...session.status, ...change };

      if (change.dirty !== undefined) setDraftDirty(session.key, change.dirty);

      if ('review' in change) setDraftReviewing(session.key, Boolean(change.review));

      for (const listener of session.listeners) listener();
    },
    // After Vim puts the cursor back, which clears the status's message.
    announce: (message) =>
      queueMicrotask(() => session.publish({ message: explainNoServer(session.path, message) })),
  };

  return session;
};

export const watchSession = (session: FileSession, listener: () => void) => {
  session.listeners.add(listener);

  return () => session.listeners.delete(listener);
};

const position = ({ state }: EditorView, { saved, status }: FileSession) => ({
  ...cursorPlace(state),
  total: state.doc.lines,
  selected: selectionText(state),
  indent: indentText(state),
  dirty: Boolean(status.gone) || !state.doc.eq(saved),
});

export const goToLine = (view: EditorView, line: number, column = 1) => {
  const { doc } = view.state;
  const { from, length } = doc.line(Math.min(Math.max(line, 1), doc.lines));
  const anchor = from + Math.min(column - 1, length);

  view.dispatch({
    selection: { anchor },
    effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
  });
};

const goToCursorOf = (view: EditorView, other: EditorView) => {
  const { line, column } = cursorPlace(other.state);

  goToLine(view, line, column);
};

export const cursorJump = (session: FileSession, view: EditorView): Jump => ({
  path: session.path,
  ...cursorPlace(view.state),
});

export const moveToLine = (session: FileSession, line?: number) => {
  if (line === session.line) return;

  session.line = line;

  if (line && session.view) {
    goToLine(session.view, line, session.navigation.arrivalColumn(session.path, line));
  }
};

const saveFailed = (session: FileSession, failure: unknown) => {
  if (failure instanceof ApiError && failure.status === 409) {
    session.publish({ changedOnDisk: true, saving: false });
  } else session.publish({ error: errorText(failure), saving: false });
};

const landOnSession = (
  current: FileSession,
  doc: Text,
  formatted: Text,
  revision: string,
  left: Text = doc,
) => {
  const panes = bothPanes(current);

  for (const pane of panes) {
    pane.saved = formatted;
    pane.revision = revision;
    pane.comparing = undefined;
    pane.status = { ...pane.status, gone: false };
  }

  if (current.view?.state.doc === doc && !doc.eq(formatted)) {
    current.view.dispatch({ changes: lineChanges(doc, formatted) });
  }

  for (const pane of panes) pane.view?.dispatch({ effects: ownSaveEffect(pane.view.state) });

  if (current.view) {
    void writeBaseline(current.key, baselineOf(current.view.state, formatted).toString());
  }

  for (const pane of panes) {
    pane.publish({
      saving: false,
      changedOnDisk: false,
      message: 'Saved',
      dirty: !(pane.view?.state.doc ?? left).eq(formatted),
    });
  }

  if (current.view) loadedLanguageServer()?.tellServerSaved(current.view);
};

export const revisionToSaveOver = async (session: FileSession) =>
  session.status.gone
    ? (await createCodeFile(session.folder, session.path)).revision
    : session.revision;

export const CHANGED_ENDINGS =
  'Saving here would change this file’s line endings, so Visor can only show it.';

const refuseSaving = (session: FileSession) => {
  if (session.refused) session.publish({ error: session.refused });
  else if (session.readOnly) session.publish({ message: 'Turn on Edit files in Visor to save' });
  else if (session.mixedEndings) session.publish({ error: CHANGED_ENDINGS });

  return session.readOnly || session.mixedEndings;
};

const isSaving = ({ status }: FileSession) => status.saving;

export const saveFile = async (
  session: FileSession,
  overwrite = false,
  format = formatsIn(session.path),
) => {
  const { view } = session;

  if (!view || bothPanes(session).some(isSaving) || refuseSaving(session)) return;

  session.publish({ saving: true, message: undefined, error: undefined });

  const { doc } = view.state;

  try {
    const revision = await revisionToSaveOver(session);

    const saved = await saveCodeFile({
      folder: session.folder,
      path: session.path,
      text: fileText(doc, session.crlf),
      ...(overwrite ? {} : { revision }),
      format,
    });

    const current = session.view ? session : (showing.get(session.key) ?? session);
    const formatted = documentOf(saved.text);

    keepSavedDraft(session.key, formatted, saved.revision);
    session.onSaved?.(saved);

    for (const pane of bothPanes(current)) refreshHead(pane.view);

    landOnSession(current, doc, formatted, saved.revision, view.state.doc);

    if (current !== session) session.publish({ saving: false });
  } catch (error) {
    saveFailed(session, error);
  }
};

export const showingSession = (key: string) => showing.get(key);

const landOnDraft = (key: string, doc: Text, formatted: Text, revision: string) => {
  const draft = readDraft(key);

  if (!draft) return;

  const formattedState =
    draft.state.doc === doc && !doc.eq(formatted)
      ? draft.state.update({ changes: lineChanges(doc, formatted) }).state
      : draft.state;

  const state = formattedState.update({ effects: ownSaveEffect(formattedState) }).state;

  void writeBaseline(key, baselineOf(state, formatted).toString());
  keepSavedDraft(key, formatted, revision, state);
  setDraftDirty(key, !state.doc.eq(formatted));
};

export const saveKeptFile = async (directory: string, path: string) => {
  const key = draftKey(directory, path);
  const draft = readDraft(key);

  if (!draft || draft.mixedEndings) throw new Error(`Visor can't save ${path} from here`);

  const { doc } = draft.state;

  const saved = await saveCodeFile({
    folder: directory,
    path,
    text: fileText(doc, draft.crlf),
    revision: draft.revision,
    format: formatsIn(path),
  });

  const formatted = documentOf(saved.text);
  const current = showing.get(key);

  landOnDraft(key, doc, formatted, saved.revision);

  if (current) landOnSession(current, doc, formatted, saved.revision);

  return saved;
};

const saveAndClose = async (session: FileSession, overwrite: boolean) => {
  await saveFile(session, overwrite);

  const { dirty, error, changedOnDisk } = session.status;

  // The tab it closes is whichever is showing, so only if that's still this one.
  if (session.view && !dirty && !error && !changedOnDisk) quitPane();
};

export const overwriteFile = (session: FileSession) => saveFile(session, true);

const writeCopy = async (session: FileSession, view: EditorView, path: string) => {
  const { doc } = view.state;

  const saved = await writeNewFile({
    folder: session.folder,
    path,
    text: fileText(doc, session.crlf),
  });

  session.files.saved(saved);

  return saved;
};

export const moveOnToCopy = async (session: FileSession, path: string) => {
  const { view, folder: directory, key } = session;

  if (!view || refuseSaving(session)) return;

  const saved = await writeCopy(session, view, path);

  await session.refreshTree();
  discardDraft(key);
  moveTabFiles(directory, (tab) => (tab === session.path ? saved.path : tab));
  session.navigation.openFile(saved.path);
};

type SaveAsOptions = { stay: boolean; forced: boolean };

const saveFileAs = async (session: FileSession, path: string, { stay, forced }: SaveAsOptions) => {
  const { view } = session;

  if (!view || bothPanes(session).some(isSaving) || refuseSaving(session)) return;

  session.publish({ saving: true, message: undefined, error: undefined });

  try {
    if (stay) {
      const saved = await writeCopy(session, view, path);

      session.publish({ saving: false, message: `Wrote ${saved.path}` });
    } else {
      await moveOnToCopy(session, path);
      session.publish({ saving: false });
    }
  } catch (error) {
    const reason = errorText(error);

    session.publish({
      saving: false,
      error: forced ? `${reason} ! only overwrites the file that’s open.` : reason,
    });
  }
};

const newLinesAreCrlf = (text: string, config: CodeEditorConfig | undefined) =>
  usesCrlf(text) || (!/[\r\n]/.test(text) && config?.endOfLine === 'crlf');

export const takeDiskVersion = (
  session: FileSession,
  file: TextFile,
  saved = documentOf(file.text),
) => {
  for (const pane of bothPanes(session)) {
    pane.saved = saved;
    pane.revision = file.revision;
    pane.crlf = newLinesAreCrlf(file.text, pane.editorConfig);
    pane.mixedEndings = hasMixedEndings(file.text);
  }
};

const nextReview = (
  session: FileSession,
  view: EditorView,
  now: Text,
  file: TextFile,
  running?: string,
) => {
  if (isOwnWrite(session.key, file.revision)) return setReview.of({ changes: [] });

  const shown = reviewOf(view.state);
  const baseline = baselineOf(view.state, session.saved);
  const changes = reviewChanges(baseline.toJSON(), now.toJSON());

  // The first change may beat a new file's own look back, and a reload should still see it.
  if (!shown.regions.length) void writeBaseline(session.key, baseline.toString());

  return setReview.of({
    baseline: changes.length ? baseline : undefined,
    by: changedBy({ count: shown.regions.length, by: shown.by }, running),
    changes,
  });
};

export const reloadFile = (session: FileSession, file: TextFile, running?: string) => {
  const saved = documentOf(file.text);
  const panes = bothPanes(session);

  const reviews = new Map(
    panes.map((pane) => [
      pane,
      pane.view ? [nextReview(pane, pane.view, saved, file, running)] : [],
    ]),
  );

  takeDiskVersion(session, file, saved);

  for (const pane of panes) pane.replacing = true;

  // Only the lines that differ, so the cursor stays put when an agent changes the file. Then undo
  // starts over: `u` would bring back what someone else's change replaced, and the revision has
  // moved on, so saving that would overwrite their work with no conflict.
  session.view?.dispatch({
    changes: lineChanges(session.view.state.doc, saved),
    annotations: [Transaction.addToHistory.of(false), fromDisk.of(true)],
  });

  for (const pane of panes) {
    const { view } = pane;

    view?.dispatch({
      effects: [
        indentCompartment.reconfigure(indentFor(file.text, pane.path, pane.editorConfig)),
        ...(reviews.get(pane) ?? []),
      ],
    });

    if (view) resetHistory(view, pane.vim);

    pane.replacing = false;
    placeComments(pane);
    refreshHead(view);
    pane.status = { ...pane.status, gone: false };
    pane.publish({ changedOnDisk: false, dirty: false });
  }
};

const fileIsBack = (session: FileSession, view: EditorView) => {
  session.status = { ...session.status, gone: false };
  session.publish({ dirty: !view.state.doc.eq(session.saved) });
};

export const followDisk = (session: FileSession, file: TextFile) => {
  const { view } = session;
  const arriving = session.watching;

  session.watching = true;

  if (!view || session.status.saving) return;

  // The first look is at what's cached, which says nothing about whether it's back.
  if (arriving && session.status.gone) fileIsBack(session, view);

  if (file.revision === session.revision) return;

  if (view.state.doc.eq(session.saved)) {
    reloadFile(session, file, arriving ? session.agent.running() : undefined);
  } else {
    refreshHead(view);
    session.publish({ changedOnDisk: true });
  }
};

export const fileRemoved = (session: FileSession) => {
  const { view } = session;

  if (!view || !(reviewOf(view.state).regions.length || !view.state.doc.eq(session.saved))) return;

  session.status = { ...session.status, gone: true };
  session.publish({ dirty: true, changedOnDisk: false });
};

export const setSessionTheme = (session: FileSession, theme: SyntaxTheme) => {
  if (theme === session.theme) {
    return;
  }

  session.theme = theme;

  if (session.large) {
    return;
  }

  session.view?.dispatch({ effects: showSyntax(session.path, theme) });
};

export const walkJumps = (session: FileSession, direction: JumpDirection) => {
  const { view, folder: directory } = session;

  if (!view) return;

  const here = cursorJump(session, view);
  const step = () => (direction === 'back' ? jumpBack(directory, here) : jumpForward(directory));

  for (let target = step(); target; target = step()) {
    if (sameJump(target, here)) continue;

    if (target.path === session.path) {
      goToLine(view, target.line, target.column);

      return;
    }

    setWalking(directory, true);

    if (session.navigation.openFile(target.path, target.line, target.column)) return;

    setWalking(directory, false);
  }

  if (session.navigation.stepHistory(direction)) return;

  session.announce(direction === 'back' ? 'No earlier jump' : 'No later jump');
};

const connectModes = (session: FileSession, view: EditorView) =>
  connectVim(view, {
    navigation: session.navigation,
    save: (overwrite) => void saveFile(session, overwrite),
    saveAs: (path, options) => void saveFileAs(session, path, options),
    saveAndClose: (overwrite) => void saveAndClose(session, overwrite),
    say: (text) => session.announce(text),
    jumped: (line, column) => recordJump(session.folder, { path: session.path, line, column }),
    walk: (direction) => walkJumps(session, direction),
    mode: (mode) => session.publish({ mode }),
    prompt: (prompt) => session.publish({ prompt }),
    yank: (text) => {
      addSelection(session, view, text);
      session.announce('Copied, and added to your next message');
    },
    pick: (text) => {
      addSelection(session, view, text);
      session.announce('Added to your next message');
    },
    ask: (question, first, last) => askOrOpenBox(session, question, first, last),
    askTarget: () => session.agent.target(),
    comment: (first, last) => startComment(session, first, last),
    pending: (pendingKeys) => session.publish({ pendingKeys }),
    note: (note, first, last) => {
      addLines(session, { first, last, note });
      session.announce('Added to your next message');
    },
  });

export const setSessionVim = (session: FileSession, vim: boolean) => {
  if (!session.view || vim === session.vim) return () => {};

  session.vim = vim;
  session.view.dispatch({ effects: editingMode(vim) });
  session.publish({ mode: 'normal' });

  return connectModes(session, session.view);
};

/** Edit files in Visor applies to a file already open, short of one the server refused to edit. */
export const setSessionReadOnly = (session: FileSession, readOnly: boolean) => {
  const next = readOnly || Boolean(session.refused);

  if (!session.view || next === session.readOnly) return;

  session.readOnly = next;
  session.view.dispatch({ effects: applyReadOnly(next) });
  session.publish({});
};

const dropFileUndo = (session: FileSession) => {
  session.fileUndo = undefined;
  session.publish({ fileUndo: false });
};

const reportReview = (session: FileSession, { state, startState }: ViewUpdate) => {
  if (reviewOf(state) === reviewOf(startState)) return;

  const review = reviewStatus(state);

  if (review?.key === session.status.review?.key) return;

  session.publish({ review });
  queueMicrotask(() => placeComments(session));
};

const reportUpdate = (session: FileSession, update: ViewUpdate, events: SessionEvents) => {
  const indent = indentText(update.state);

  passToTwin(session, update);

  if (!update.docChanged && foldedRanges(update.startState) !== foldedRanges(update.state)) {
    queueMicrotask(() => placeComments(session));
  }

  if (indent !== session.status.indent) session.publish({ indent });

  reportReview(session, update);

  if (!update.docChanged && !update.selectionSet) return;

  const next = position(update.view, session);

  session.publish({ ...next, message: undefined });

  if (update.docChanged && !session.replacing) {
    followEdits(session, update);

    // The pane it was typed in saves it, or both would, and the second would look like a conflict.
    if (!isFromTwin(update)) session.noteEdit?.();
  }

  if (update.docChanged && session.fileUndo) dropFileUndo(session);

  events.onCursor?.(next.line);
};

// Saving goes first, from the box too. A reflex Esc in Vim stays in the file, rather than reaching
// the Code view, where it would leave.
const watchKeys = (session: FileSession, view: EditorView) => {
  const onSaveKey = (event: KeyboardEvent) => {
    if (!matchesAction(event, 'editor.save')) return;

    event.preventDefault();
    event.stopPropagation();
    void saveFile(session);
  };

  const onEscape = (event: KeyboardEvent) => {
    // The comment box's own Esc closes it, which needs to reach React.
    if (event.target instanceof Element && event.target.closest('[data-file-editor-comment]')) {
      return;
    }

    if (session.vim && event.key === 'Escape') event.stopPropagation();
  };

  view.dom.addEventListener('keydown', onSaveKey, true);
  view.dom.addEventListener('keydown', onEscape);

  return () => {
    view.dom.removeEventListener('keydown', onSaveKey, true);
    view.dom.removeEventListener('keydown', onEscape);
  };
};

const importLanguageServer = () => import('../lsp/file-editor-lsp');

let languageServer: Awaited<ReturnType<typeof importLanguageServer>> | undefined;

export const loadedLanguageServer = () => languageServer;

export const loadLanguageServer = async () => (languageServer ??= await importLanguageServer());

const connectLanguageServer = (session: FileSession, view: EditorView) => {
  const language = lspLanguage(session.path);
  const server = lspServerOf(session.path);

  if (!language || !server || session.large) return () => {};

  let wanted = !session.readOnly;

  const connection = createIdleReconnect({
    view,
    enabled: () => wanted,
    load: async () => {
      const [lsp, outline, { holdLspClient }] = await Promise.all([
        loadLanguageServer(),
        import('../lsp/outline'),
        import('../lsp/sessions'),
      ]);

      return { lsp, outline, holdLspClient };
    },
    hold: ({ holdLspClient }, onStop) => holdLspClient(session.folder, onStop, server),
    attach: ({ lsp, outline }, started) => {
      const { folder: directory, path } = session;

      const features = lsp.lspExtension(started, fileUri(directory, path), language, {
        folder: directory,
        path,
      });

      view.dispatch({ effects: lspFeatures([features, outline.lspOutline]) });
    },
    clear: (loaded, fallback) => {
      loaded?.lsp.removeLanguageFeatures(view, lspFeatures(fallback));
    },
  });

  session.startServer = () => {
    wanted = true;

    return connection.connect();
  };

  return () => {
    session.startServer = undefined;
    connection.dispose();
  };
};

export const languageServerReady = async ({ startServer }: FileSession) => {
  await startServer?.();
};

const openState = (session: FileSession) =>
  readDraft(session.key)?.state ??
  fileEditorState({
    path: session.path,
    text: session.initialText,
    // One Text for both, so checking for edits on each cursor move doesn't compare it all.
    ...(session.large ? { doc: session.saved, plain: true } : {}),
    theme: session.theme,
    vim: session.vim,
    readOnly: session.readOnly,
    seed: session.seed,
  });

const handlersOf = (session: FileSession, view: EditorView, events: SessionEvents) => ({
  update: (update: ViewUpdate) => reportUpdate(session, update, events),
  comment: (from: number, to: number) => {
    const { first, last } = selectedLines(view);
    const within = from === to && first <= from && from <= last;

    if (within && !view.state.selection.main.empty) startComment(session, first, last);
    else startComment(session, from, to);
  },
  walk: (direction: JumpDirection) => walkJumps(session, direction),
  openThreads: (ids: readonly string[]) => session.native?.open(ids),
});

const keepForLater = (session: FileSession, view: EditorView) => {
  const { commenting } = session.status;

  if (session.large) {
    view.destroy();

    return;
  }

  const scrollTop = view.scrollDOM.scrollTop;
  const scrollLeft = view.scrollDOM.scrollLeft;
  const scroll = view.scrollSnapshot();

  viewHandlers.delete(view);
  // A later visit connects again, to a server that may not be this one.
  view.dispatch({ effects: [lspFeatures([]), copilotFeatures([])] });
  view.dom.remove();

  keepDraft(session.key, {
    state: view.state,
    view,
    editorConfig: session.editorConfig,
    languageLoaded: session.languageLoaded,
    scrollTop,
    scrollLeft,
    saved: session.saved,
    revision: session.revision,
    scroll,
    vim: session.vim,
    crlf: session.crlf,
    mixedEndings: session.mixedEndings,
    fileUndo: session.fileUndo,
    comparing: session.comparing,
    ...(session.status.gone ? { gone: true } : {}),
    ...(commenting
      ? { commenting: { ...commenting, note: session.writing ?? commenting.note } }
      : {}),
  });
};

const indentSample = (doc: Text) =>
  doc.sliceString(0, doc.line(Math.min(doc.lines, SAMPLE_LINES)).to);

const applyIndent = (session: FileSession, view: EditorView) =>
  view.dispatch({
    effects: indentCompartment.reconfigure(
      indentFor(indentSample(view.state.doc), session.path, session.editorConfig),
    ),
  });

const adoptEditorConfig = async (session: FileSession, view: EditorView) => {
  const config = await readCodeEditorConfig(session.folder, session.path).catch(() => undefined);

  if (!config || session.view !== view) return;

  session.editorConfig = config;
  applyIndent(session, view);

  if (config.endOfLine === 'crlf' && session.saved.lines === 1 && !session.crlf) {
    session.crlf = true;
    session.publish({});
  }
};

const autosaveFor = (session: FileSession, view: EditorView) => () =>
  autosaveReadiness({
    ...session,
    typing: view.composing || completionStatus(view.state) !== null,
  });

const saveOnLeaving = (session: FileSession, events: SessionEvents) => {
  if (
    editorSettings.getState().autosave !== 'off' &&
    autosaveReadiness({ ...session, vim: false, typing: false }) === 'save'
  ) {
    void saveKeptFile(session.folder, session.path).then(events.onSaved, () => {});
  }
};

const startAutosaving = (session: FileSession, view: EditorView) => {
  const autosave = startAutosave({
    readiness: autosaveFor(session, view),
    save: () => void saveFile(session),
  });

  const onHidden = () => {
    if (document.hidden) autosave.left();
  };

  session.noteEdit = autosave.edited;
  window.addEventListener('blur', autosave.left);
  document.addEventListener('visibilitychange', onHidden);

  return () => {
    autosave.stop();
    session.noteEdit = undefined;
    window.removeEventListener('blur', autosave.left);
    document.removeEventListener('visibilitychange', onHidden);
  };
};

const handToTwin = (session: FileSession, twin: FileSession) => {
  const box = session.status.commenting;

  leaveTwin(session);
  showing.set(session.key, twin);

  if (box && !twin.status.commenting) {
    twin.writing = session.writing;
    twin.publish({ commenting: box });
    placeComments(twin);
  }
};

const watchWhileOpen = (session: FileSession, view: EditorView) => {
  const disconnect = connectModes(session, view);
  const stopKeys = watchKeys(session, view);
  const stopComments = subscribeSnippets(() => placeComments(session));
  const stopOptions = followViewOptions(view, session.path);
  const stopIndent = subscribeLanguageSettings(() => applyIndent(session, view));

  // Git's copy is UTF-8 or too big to compare, so it'd say every line had changed.
  const stopHead =
    session.large || session.encoding ? () => {} : followHead(view, session.folder, session.path);

  const stopAutosave = startAutosaving(session, view);

  return () => {
    disconnect();
    stopKeys();
    stopComments();
    stopOptions();
    stopIndent();
    stopHead();
    stopAutosave();
  };
};

const openView = (session: FileSession, parent: HTMLElement, events: SessionEvents) => {
  const twin = showing.get(session.key);
  const twinView = twin?.view;
  const draft = twinView ? undefined : readDraft(session.key);
  const reused = draft?.view;

  reopenDraft(session.key);

  if (twin && twinView) joinTwin(session, twin);

  let view: EditorView;

  if (reused) {
    draft.view = undefined;
    session.editorConfig = draft.editorConfig;
    session.languageLoaded = draft.languageLoaded;
    parent.append(reused.dom);
    reused.requestMeasure();

    if (draft.scrollTop !== undefined) reused.scrollDOM.scrollTop = draft.scrollTop;

    if (draft.scrollLeft !== undefined) reused.scrollDOM.scrollLeft = draft.scrollLeft;

    view = reused;
  } else {
    view = new EditorView({
      state: twinView ? stateFromTwin(session, twinView) : openState(session),
      parent,
      ...(draft?.scroll ? { scrollTo: draft.scroll } : {}),
    });
  }

  session.view = view;
  viewHandlers.set(view, handlersOf(session, view, events));

  if (draft && draft.vim !== session.vim) view.dispatch({ effects: editingMode(session.vim) });

  if (draft && !session.large && draft.state.facet(syntaxSource).theme !== session.theme) {
    view.dispatch({ effects: showSyntax(session.path, session.theme) });
  }

  view.dispatch({ effects: applyReadOnly(session.readOnly) });

  return { view, reused: Boolean(reused) };
};

const syncSelectionOnFocus = (view: EditorView) => {
  const onFocus = () => {
    const selection = view.contentDOM.ownerDocument.getSelection();

    if (!selection) return;

    const { anchor, head } = view.state.selection.main;
    const from = view.domAtPos(anchor);
    const to = head === anchor ? from : view.domAtPos(head);

    selection.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
  };

  view.contentDOM.addEventListener('focus', onFocus, { once: true });

  return () => view.contentDOM.removeEventListener('focus', onFocus);
};

export const attachSession = (session: FileSession, parent: HTMLElement, events: SessionEvents) => {
  const twinView = showing.get(session.key)?.view;
  const { view, reused } = openView(session, parent, events);
  // oxlint-disable-next-line visor/comments -- CodeMirror caches selectionRange across DOM detach
  // A reused view's DOM was detached, so focusing it resets the browser selection to offset 0 while
  // CodeMirror's cached selectionRange still holds the old node; sync DOM selection on first focus.
  const stopFocusSync = reused ? syncSelectionOnFocus(view) : undefined;
  const releaseServer = connectLanguageServer(session, view);

  const releaseCopilot = connectCopilot(view, {
    folder: session.folder,
    path: session.path,
    off: session.readOnly || session.large,
    say: (message) => session.announce(message),
  });

  session.onSaved = events.onSaved;

  if (!twinView) showing.set(session.key, session);

  const stopWatching = watchWhileOpen(session, view);

  placeComments(session);

  if (!session.large) {
    if (!session.languageLoaded) {
      void loadLanguage(view, session.path).then(() => {
        session.languageLoaded = true;
      });
    }

    if (!reused || session.editorConfig === undefined) {
      void adoptEditorConfig(session, view);
    }
  }

  noteLanguageSeen(languageName(session.path));
  session.publish({ ...position(view, session), review: reviewStatus(view.state) });

  if (session.fileUndo && !view.state.doc.eq(session.fileUndo.after)) dropFileUndo(session);

  enteredFile(session.folder, session.path, () => cursorJump(session, view));

  if (twinView) goToCursorOf(view, twinView);

  if (session.line) {
    goToLine(view, session.line, session.navigation.arrivalColumn(session.path, session.line));
  }

  return () => {
    stopFocusSync?.();
    leftFile(session.folder, cursorJump(session, view));
    stopWatching();
    releaseServer();
    releaseCopilot();

    if (session.twin) {
      handToTwin(session, session.twin);
      view.destroy();
    } else {
      if (showing.get(session.key) === session) showing.delete(session.key);

      keepForLater(session, view);
      saveOnLeaving(session, events);
    }

    session.view = undefined;
  };
};
