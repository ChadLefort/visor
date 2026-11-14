import { completionStatus } from '@codemirror/autocomplete';
import { foldedRanges } from '@codemirror/language';
import { Text, Transaction } from '@codemirror/state';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeEditorConfig, CodeFile } from '@visor/shared/code/code';
import { ApiError, errorText } from '@visor/ui/api';
import { matchesAction } from '@visor/ui/keys/keymap';
import type { VimModeName } from '@visor/ui/vim/VimMode';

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
import { lspLanguage, lspServerOf } from '../lsp/language';
import { explainNoServer } from '../lsp/status';
import { fileUri } from '../lsp/uri';
import { createCodeFile, readCodeEditorConfig, saveCodeFile } from '../queries';
import { isOwnWrite, writeBaseline } from '../review/baselines';
import { changedBy, reviewChanges } from '../review/changes';
import {
  baselineOf,
  linesOf,
  ownSaveEffect,
  reviewOf,
  type ReviewStatus,
  reviewStatus,
  setReview,
} from '../review/field';
import { moveTabFiles } from '../tabs/code-tabs';
import type { PendingKeys } from '../vim/editor-keys';
import { connectVim, quitPane } from '../vim/file-editor-vim';
import type { VimPrompt } from '../vim/prompt';
import { whileVisible } from '../while-visible';
import { autosaveReadiness, startAutosave } from './autosave';
import { autosaveMode } from './autosave-mode';
import {
  discardDraft,
  draftKey,
  type FileUndo,
  keepDraft,
  keepSavedDraft,
  readDraft,
  reopenDraft,
  setDraftDirty,
  setDraftReviewing,
} from './drafts';
import type { OtherFiles } from './file-edits';
import type { EditorNavigation } from './file-opener';
import { fileSyntax } from './file-syntax';
import { indentCompartment, SAMPLE_LINES } from './indent';
import {
  enteredFile,
  type Jump,
  jumpBack,
  jumpForward,
  leftFile,
  recordJump,
  sameJump,
  setWalking,
} from './jumps';
import { noteLanguageSeen, subscribeLanguageSettings } from './language-settings';
import { hasMixedEndings, usesCrlf } from './line-endings';
import { formatsIn, indentFor } from './per-language';
import { writeNewFile } from './save-as';
import {
  copilotCompartment,
  editingHistory,
  editingKeys,
  fileEditorState,
  followViewOptions,
  fromDisk,
  historyCompartment,
  type JumpDirection,
  languageOf,
  loadLanguage,
  lspCompartment,
  readOnlyCompartment,
  readOnlyMode,
  syntaxCompartment,
  viewHandlers,
  vimCompartment,
} from './setup';
import { indentText, languageName, selectionText } from './status';
import { lineChanges } from './text-edits';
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
  /** What a Vim prompt is open for, which the mode's color and name follow while it's open. */
  prompt?: VimPrompt;
  /** What Vim's waiting for the rest of, for which-key. */
  pendingKeys?: PendingKeys;
  /** The comment box that's open, and the lines it's about, counting from one. */
  commenting?: { id: string; first: number; last: number; note: string; whole?: true };
  changedOnDisk: boolean;
  /** Changes on disk being reviewed or compared. */
  review?: ReviewStatus;
  /** The file's been deleted on disk, and what's here is all that's left of it. */
  gone?: boolean;
  saving: boolean;
  message?: string;
  /** Why the last save or reload failed, which stays until the next one. */
  error?: string;
  /** The last change wrote other files too, and can still be undone across them. */
  fileUndo?: boolean;
};

export type SessionEvents = {
  onCursor?: (line: number) => void;
  onSaved: (saved: TextFile) => void;
};

/** How this editor reaches the conversations in its folder. */
export type SessionAgent = {
  /** What a question would go to, if there's anything to ask. */
  target: () => string | undefined;
  /** Sends a question with what's waiting for this folder, and says where it went. */
  ask: (question: string, key?: string) => Promise<string>;
  /** Sends what's waiting now, comments only, then shows the conversation it went to. */
  sendComments: (key?: string) => Promise<string>;
  /** Starts a chat with the same, and says what it's called. */
  startChat: (question: string) => Promise<string>;
  /** The conversation working in this folder, whose diff shows it. */
  diffKey: () => string | undefined;
  /** The one conversation running in this folder, if it's only one. */
  running: () => string | undefined;
};

export type SessionOptions = {
  folder: string;
  file: TextFile;
  line?: number;
  theme: SyntaxTheme;
  vim: boolean;
  /** With editing off: everything but changing the file. */
  readOnly: boolean;
  agent: SessionAgent;
  navigation: EditorNavigation;
  files: OtherFiles;
  /** Asks for the tree again, and says once it has it. */
  refreshTree: () => Promise<unknown>;
};

/** One open file's editing state. It lives outside React, which only attaches and watches it. */
export type FileSession = {
  publish: (change: Partial<FileEditorStatus>) => void;
  announce: (message: string) => void;
  key: string;
  folder: string;
  path: string;
  initialText: string;
  crlf: boolean;
  saved: Text;
  revision: string;
  line?: number;
  theme: SyntaxTheme;
  vim: boolean;
  /** With editing off, or a file that can't be saved. */
  readOnly: boolean;
  /** Why a file that's read-only for itself can't be saved. */
  refused?: string;
  /** Too big to edit: no colors, Git marks, language server or kept state. */
  large: boolean;
  /** Named when it isn't UTF-8. */
  encoding?: string;
  agent: SessionAgent;
  navigation: EditorNavigation;
  files: OtherFiles;
  refreshTree: SessionOptions['refreshTree'];
  /** Past the first look at the file since it opened, so a change now is one happening here. */
  watching?: boolean;
  /** What's on disk while your text is being compared with it. */
  comparing?: TextFile;
  /** Where each comment and change on this file is drawn among its lines. */
  commentHosts: Map<string, HTMLElement>;
  /** Where the agent's comments on this file are now, past edits since they were left. */
  agentLines: Map<string, number>;
  /** Has the language server running for this file, and says when it's ready. */
  startServer?: () => Promise<void>;
  /** What's typed in the open comment box, which React holds and stays when the file's left. */
  writing?: string;
  /** Taking the file from disk, which isn't an edit comments should follow. */
  replacing?: boolean;
  /** More than one kind of line ending, which a save can't keep. */
  mixedEndings: boolean;
  /** What `.editorconfig` says about this file, once that's been read. */
  editorConfig?: CodeEditorConfig;
  /** How to undo the last change across files, for as long as that's still on offer. */
  fileUndo?: FileUndo;
  /** Tells autosave there's been an edit. */
  noteEdit?: () => void;
  onSaved?: SessionEvents['onSaved'];
  view?: EditorView;
  /** The other pane's session, while both show this file. */
  twin?: FileSession;
  status: FileEditorStatus;
  listeners: Set<() => void>;
};

// The session showing each file, so a save that finishes after leaving it can tell the new one. A
// split can show one file twice: this holds one of the two, and it holds the other as its `twin`.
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
  folder,
  file,
  line,
  theme,
  vim,
  readOnly,
  agent,
  navigation,
  files,
  refreshTree,
}: SessionOptions): FileSession => {
  const key = draftKey(folder, file.path);
  const draft = readDraft(key);
  const large = Boolean(file.large);

  const session: FileSession = {
    key,
    folder,
    path: file.path,
    initialText: file.text,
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

const position = ({ state }: EditorView, { saved, status }: FileSession) => {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);

  return {
    line: line.number,
    column: head - line.from + 1,
    total: state.doc.lines,
    selected: selectionText(state),
    indent: indentText(state),
    // With nothing on disk any more, all of it is unsaved.
    dirty: Boolean(status.gone) || !state.doc.eq(saved),
  };
};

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
  const { head } = other.state.selection.main;
  const line = other.state.doc.lineAt(head);

  goToLine(view, line.number, head - line.from + 1);
};

export const cursorJump = (session: FileSession, view: EditorView): Jump => {
  const { head } = view.state.selection.main;
  const line = view.state.doc.lineAt(head);

  return { path: session.path, line: line.number, column: head - line.from + 1 };
};

export const moveToLine = (session: FileSession, line?: number) => {
  if (line === session.line) return;

  session.line = line;

  if (line && session.view)
    goToLine(session.view, line, session.navigation.arrivalColumn(session.path, line));
};

const saveFailed = (session: FileSession, failure: unknown) => {
  if (failure instanceof ApiError && failure.status === 409)
    session.publish({ changedOnDisk: true, saving: false });
  else session.publish({ error: errorText(failure), saving: false });
};

// What's on disk now. Anything typed since stays unsaved, on top of it, rather than being overwritten.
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

  if (current.view?.state.doc === doc && !doc.eq(formatted))
    current.view.dispatch({ changes: lineChanges(doc, formatted) });

  for (const pane of panes) pane.view?.dispatch({ effects: ownSaveEffect(pane.view.state) });

  if (current.view)
    void writeBaseline(current.key, baselineOf(current.view.state, formatted).toString());

  for (const pane of panes)
    pane.publish({
      saving: false,
      changedOnDisk: false,
      message: 'Saved',
      dirty: !(pane.view?.state.doc ?? left).eq(formatted),
    });

  if (current.view) loadedLanguageServer()?.tellServerSaved(current.view);
};

/** What a save starts from: a file deleted on disk is made again first, since only that's listed. */
export const revisionToSaveOver = async (session: FileSession) =>
  session.status.gone
    ? (await createCodeFile(session.folder, session.path)).revision
    : session.revision;

const CHANGED_ENDINGS =
  'Saving here would change this file’s line endings, so Visor can only show it.';

// Says why, if this file can't be saved from here at all.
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
      // CodeMirror holds lines without their endings, so a CRLF file gets them back here.
      text: doc.sliceString(0, doc.length, session.crlf ? '\r\n' : '\n'),
      ...(overwrite ? {} : { revision }),
      format,
    });

    // Its twin has its own copy of the text, which a formatter's lines would only reach through this.
    const current = session.view ? session : (showing.get(session.key) ?? session);
    const formatted = documentOf(saved.text);

    keepSavedDraft(session.key, formatted, saved.revision);
    session.onSaved?.(saved);

    for (const pane of bothPanes(current)) refreshHead(pane.view);

    landOnSession(current, doc, formatted, saved.revision, view.state.doc);

    if (current !== session) session.publish({ saving: false });
  } catch (failure) {
    saveFailed(session, failure);
  }
};

export const showingSession = (key: string) => showing.get(key);

// The formatter's lines replace what was saved, unless it's been typed in since. Whatever differs
// from disk now is what's still unsaved.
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

/**
 * Saves a file whose tab isn't showing, from the state it was left in, through the same route and
 * revision check as any save. If it was opened meanwhile, the open editor takes the result too.
 */
export const saveKeptFile = async (folder: string, path: string) => {
  const key = draftKey(folder, path);
  const draft = readDraft(key);

  if (!draft || draft.mixedEndings) throw new Error(`Visor can't save ${path} from here`);

  const { doc } = draft.state;

  const saved = await saveCodeFile({
    folder,
    path,
    text: doc.sliceString(0, doc.length, draft.crlf ? '\r\n' : '\n'),
    revision: draft.revision,
    format: formatsIn(path),
  });

  const formatted = documentOf(saved.text);
  const current = showing.get(key);

  landOnDraft(key, doc, formatted, saved.revision);

  if (current) landOnSession(current, doc, formatted, saved.revision);

  return saved;
};

// :wq and :x, which close what :q does, unless the save didn't land.
const saveAndClose = async (session: FileSession, overwrite: boolean) => {
  await saveFile(session, overwrite);

  const { dirty, error, changedOnDisk } = session.status;

  // The tab it closes is whichever is showing, so only if that's still this one.
  if (session.view && !dirty && !error && !changedOnDisk) quitPane();
};

export const overwriteFile = (session: FileSession) => saveFile(session, true);

// CodeMirror holds lines without their endings, so a CRLF file gets them back here.
const writeCopy = async (session: FileSession, view: EditorView, path: string) => {
  const { doc } = view.state;

  const saved = await writeNewFile({
    folder: session.folder,
    path,
    text: doc.sliceString(0, doc.length, session.crlf ? '\r\n' : '\n'),
  });

  session.files.saved(saved);

  return saved;
};

/**
 * `:saveas` and Save as: the edits go to the new file, whose tab takes this one's place, and this
 * file stays as it last was on disk, as Vim leaves it. Throws if it can't, leaving everything as it is.
 */
export const moveOnToCopy = async (session: FileSession, path: string) => {
  const { view, folder, key } = session;

  if (!view || refuseSaving(session)) return;

  const saved = await writeCopy(session, view, path);

  await session.refreshTree();
  discardDraft(key);
  moveTabFiles(folder, (tab) => (tab === session.path ? saved.path : tab));
  session.navigation.openFile(saved.path);
};

type SaveAsOptions = { stay: boolean; forced: boolean };

/** `:w path` writes a copy and stays here, and `:saveas path` moves on to it. Never overwrites. */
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
  } catch (failure) {
    // The ! only ever overwrites the file that's open, so it's worth saying that's why it didn't.
    const reason = errorText(failure);

    session.publish({
      saving: false,
      error: forced ? `${reason} ! only overwrites the file that’s open.` : reason,
    });
  }
};

export const reportFileError = (session: FileSession, error: string) => session.publish({ error });

// Only with nothing to go on: a file that already ends its lines one way keeps doing it, since a
// save can't mix them.
const newLinesAreCrlf = (text: string, config: CodeEditorConfig | undefined) =>
  usesCrlf(text) || (!/[\r\n]/.test(text) && config?.endOfLine === 'crlf');

// What you last looked at stays as it was, and whatever differs from it now is what's new. Your own
// write just moves it along. Off to the side of switching files, since only a change gets here.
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
  const changes = reviewChanges(linesOf(baseline), linesOf(now));

  // The first change may beat a new file's own look back, and a reload should still see it.
  if (!shown.regions.length) void writeBaseline(session.key, baseline.toString());

  return setReview.of({
    baseline: changes.length ? baseline : undefined,
    by: changedBy({ count: shown.regions.length, by: shown.by }, running),
    changes,
  });
};

const replaceDocument = (session: FileSession, file: TextFile, running?: string) => {
  const saved = documentOf(file.text);
  const panes = bothPanes(session);

  // Each pane shows it, from what it had before the text changes.
  const reviews = new Map(
    panes.map((pane) => [
      pane,
      pane.view ? [nextReview(pane, pane.view, saved, file, running)] : [],
    ]),
  );

  for (const pane of panes) {
    pane.saved = saved;
    pane.revision = file.revision;
    pane.crlf = newLinesAreCrlf(file.text, pane.editorConfig);
    pane.mixedEndings = hasMixedEndings(file.text);
    pane.replacing = true;
  }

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
    view?.dispatch({ effects: historyCompartment.reconfigure([]) });
    view?.dispatch({ effects: historyCompartment.reconfigure(editingHistory(pane.vim)) });
    pane.replacing = false;
    placeComments(pane);
    refreshHead(view);
    pane.status = { ...pane.status, gone: false };
    pane.publish({ changedOnDisk: false, dirty: false });
  }
};

/** Takes what's on disk, dropping any edits. */
export const reloadFile = replaceDocument;

// Back from being deleted. Whatever's there now goes through the usual checks from here.
const fileIsBack = (session: FileSession, view: EditorView) => {
  session.status = { ...session.status, gone: false };
  session.publish({ dirty: !view.state.doc.eq(session.saved) });
};

/** Something else changed the file. Clean, the editor follows it; with edits, the owner decides. */
export const followDisk = (session: FileSession, file: TextFile) => {
  const { view } = session;
  const arriving = session.watching;

  session.watching = true;

  // A read that crosses a save, which is about to say what's on disk.
  if (!view || session.status.saving) return;

  // The first look is at what's cached, which says nothing about whether it's back.
  if (arriving && session.status.gone) fileIsBack(session, view);

  if (file.revision === session.revision) return;

  if (view.state.doc.eq(session.saved))
    replaceDocument(session, file, arriving ? session.agent.running() : undefined);
  else {
    refreshHead(view);
    session.publish({ changedOnDisk: true });
  }
};

/** Deleted on disk. What's being looked at or edited stays, and saving it makes the file again. */
export const fileRemoved = (session: FileSession) => {
  const { view } = session;

  if (!view || !(reviewOf(view.state).regions.length || !view.state.doc.eq(session.saved))) return;

  session.status = { ...session.status, gone: true };
  session.publish({ dirty: true, changedOnDisk: false });
};

export const setSessionTheme = (session: FileSession, theme: SyntaxTheme) => {
  session.theme = theme;

  if (session.large) return;

  session.view?.dispatch({
    effects: syntaxCompartment.reconfigure(
      fileSyntax({ language: languageOf(session.path), theme }),
    ),
  });
};

/** Ctrl-O and Ctrl-I. A step that can't be taken, like a file since deleted, is passed over. */
export const walkJumps = (session: FileSession, direction: JumpDirection) => {
  const { view, folder } = session;

  if (!view) return;

  const here = cursorJump(session, view);
  const step = () => (direction === 'back' ? jumpBack(folder, here) : jumpForward(folder));

  for (let target = step(); target; target = step()) {
    if (sameJump(target, here)) continue;

    if (target.path === session.path) {
      goToLine(view, target.line, target.column);

      return;
    }

    setWalking(folder, true);

    if (session.navigation.openFile(target.path, target.line, target.column)) return;

    setWalking(folder, false);
  }

  session.announce(direction === 'back' ? 'No earlier jump' : 'No later jump');
};

const connectModes = (session: FileSession, view: EditorView) =>
  connectVim(view, {
    navigation: session.navigation,
    save: (_target, overwrite) => void saveFile(session, overwrite),
    saveAs: (path, options) => void saveFileAs(session, path, options),
    saveAndClose: (_target, overwrite) => void saveAndClose(session, overwrite),
    say: (text) => session.announce(text),
    jumped: (line, column) => recordJump(session.folder, { path: session.path, line, column }),
    walk: (direction) => walkJumps(session, direction),
    mode: (_target, mode) => session.publish({ mode }),
    prompt: (prompt) => session.publish({ prompt }),
    yank: (_target, text) => {
      addSelection(session, view, text);
      session.announce('Copied, and added to your next message');
    },
    pick: (_target, text) => {
      addSelection(session, view, text);
      session.announce('Added to your next message');
    },
    ask: (_target, question, first, last) => askOrOpenBox(session, question, first, last),
    askTarget: () => session.agent.target(),
    comment: (_target, first, last) => startComment(session, first, last),
    pending: (pendingKeys) => session.publish({ pendingKeys }),
    note: (_target, note, first, last) => {
      addLines(session, { first, last, note });
      session.announce('Added to your next message');
    },
  });

export const setSessionVim = (session: FileSession, vim: boolean) => {
  if (!session.view || vim === session.vim) return () => {};

  session.vim = vim;
  session.view.dispatch({
    effects: [
      vimCompartment.reconfigure(editingKeys(vim)),
      historyCompartment.reconfigure(editingHistory(vim)),
    ],
  });
  session.publish({ mode: 'normal' });

  return connectModes(session, session.view);
};

const dropFileUndo = (session: FileSession) => {
  session.fileUndo = undefined;
  session.publish({ fileUndo: false });
};

// Only when a change comes or goes, not as each one moves along with typing.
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

  // Comments on folded lines move to stay in sight.
  if (!update.docChanged && foldedRanges(update.startState) !== foldedRanges(update.state))
    queueMicrotask(() => placeComments(session));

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
    if (event.target instanceof Element && event.target.closest('[data-file-editor-comment]'))
      return;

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

/** The language server's code if a file has loaded it, for what can't wait for it. */
export const loadedLanguageServer = () => languageServer;

// Only files a language server could know load this, and only when one opens.
export const loadLanguageServer = async () => (languageServer ??= await importLanguageServer());

const connectLanguageServer = (session: FileSession, view: EditorView) => {
  const language = lspLanguage(session.path);
  const server = lspServerOf(session.path);

  if (!language || !server || session.large) return () => {};

  let gone = false;
  let wanted = !session.readOnly;
  let release: (() => void) | undefined;
  let starting: Promise<void> | undefined;

  const connect = () => {
    wanted = true;

    return (starting ??= (async () => {
      const [lsp, outline, { holdLspClient }] = await Promise.all([
        loadLanguageServer(),
        import('../lsp/outline'),
        import('../lsp/sessions'),
      ]);

      if (gone || release) return;

      const stop = () => {
        release = undefined;

        if (!gone) lsp.removeLanguageFeatures(view, lspCompartment);
      };

      const held = holdLspClient(session.folder, stop, server);

      release = held.release;

      const started = await held.ready;

      if (!gone && started) {
        const { folder, path } = session;

        const features = lsp.lspExtension(started, fileUri(folder, path), language, {
          folder,
          path,
        });

        view.dispatch({ effects: lspCompartment.reconfigure([features, outline.lspOutline]) });
      } else if (!gone) stop();
    })().finally(() => {
      starting = undefined;
    }));
  };

  session.startServer = connect;

  const stopComingBack = whileVisible(() => wanted && void connect());

  return () => {
    session.startServer = undefined;
    stopComingBack();
    gone = true;
    release?.();
  };
};

/** For anything that needs the server, which reading a file doesn't start until now. */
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
});

const keepForLater = (session: FileSession, view: EditorView) => {
  const { commenting } = session.status;

  // Coming back is only a read, and it's a lot to keep hold of.
  if (session.large) return;

  keepDraft(session.key, {
    // A later visit connects again, to a server that may not be this one.
    state: view.state.update({
      effects: [lspCompartment.reconfigure([]), copilotCompartment.reconfigure([])],
    }).state,
    saved: session.saved,
    revision: session.revision,
    scroll: view.scrollSnapshot(),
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

// Enough of the text to go by, without joining up a whole long file.
const indentSample = (doc: Text) =>
  doc.sliceString(0, doc.line(Math.min(doc.lines, SAMPLE_LINES)).to);

const applyIndent = (session: FileSession, view: EditorView) =>
  view.dispatch({
    effects: indentCompartment.reconfigure(
      indentFor(indentSample(view.state.doc), session.path, session.editorConfig),
    ),
  });

// Off to the side, so opening a file never waits for it. The indent may change just after it opens.
const adoptEditorConfig = async (session: FileSession, view: EditorView) => {
  // Without it the file keeps the indent its own lines suggest, which is what it opened with.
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

// From the state kept as it left, since the editor's gone before the answer's back, and a file being
// left isn't being typed in any more, whatever mode it was in. Whatever goes wrong leaves its tab
// showing unsaved edits, and a conflict comes up when it opens again.
const saveOnLeaving = (session: FileSession, events: SessionEvents) => {
  if (
    autosaveMode() !== 'off' &&
    autosaveReadiness({ ...session, vim: false, typing: false }) === 'save'
  )
    void saveKeptFile(session.folder, session.path).then(events.onSaved, () => {});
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

// The pane staying on this file keeps it, and what it's keeping for later, including an open box.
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

// What an open file keeps up with, until it's left.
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

// On what the other pane has if there is one, or else on what was kept.
const openView = (session: FileSession, parent: HTMLElement, events: SessionEvents) => {
  const twin = showing.get(session.key);
  const twinView = twin?.view;
  const draft = twinView ? undefined : readDraft(session.key);

  reopenDraft(session.key);

  if (twin && twinView) joinTwin(session, twin);

  const view = new EditorView({
    state: twinView ? stateFromTwin(session, twinView) : openState(session),
    parent,
    ...(draft?.scroll ? { scrollTo: draft.scroll } : {}),
  });

  session.view = view;
  viewHandlers.set(view, handlersOf(session, view, events));

  // Its state was kept with the keys from then, and the preference may have changed since.
  if (draft && draft.vim !== session.vim)
    view.dispatch({
      effects: [
        vimCompartment.reconfigure(editingKeys(session.vim)),
        historyCompartment.reconfigure(editingHistory(session.vim)),
      ],
    });

  // Kept state may be from before the setting changed.
  view.dispatch({ effects: readOnlyCompartment.reconfigure(readOnlyMode(session.readOnly)) });

  return view;
};

/** Opens the editor in `parent`. Returns what closes it, keeping any unsaved edits as a draft. */
export const attachSession = (session: FileSession, parent: HTMLElement, events: SessionEvents) => {
  const twinView = showing.get(session.key)?.view;
  const view = openView(session, parent, events);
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
    void loadLanguage(view, session.path);
    void adoptEditorConfig(session, view);
  }

  noteLanguageSeen(languageName(session.path));
  session.publish({ ...position(view, session), review: reviewStatus(view.state) });

  if (session.fileUndo && !view.state.doc.eq(session.fileUndo.after)) dropFileUndo(session);

  enteredFile(session.folder, session.path);

  // As `:vs` does, it opens where the other pane is.
  if (twinView) goToCursorOf(view, twinView);

  if (session.line)
    goToLine(view, session.line, session.navigation.arrivalColumn(session.path, session.line));

  return () => {
    leftFile(session.folder, cursorJump(session, view));
    stopWatching();

    if (session.twin) handToTwin(session, session.twin);
    else {
      if (showing.get(session.key) === session) showing.delete(session.key);

      keepForLater(session, view);
      saveOnLeaving(session, events);
    }

    view.destroy();
    session.view = undefined;
    releaseServer();
    releaseCopilot();
  };
};
