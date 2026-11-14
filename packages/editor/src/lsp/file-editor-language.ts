import { ChangeSet, type Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { addLines } from '../comments/file-comments';
import { draftKey, isDraftDirty } from '../file-editor/drafts';
import { readForEdits, saveFileEdits } from '../file-editor/file-edits';
import { offerFileUndo, trackWrites } from '../file-editor/file-undo';
import { recordJump } from '../file-editor/jumps';
import {
  cursorJump,
  goToLine,
  languageServerReady,
  loadedLanguageServer,
  loadLanguageServer,
  saveFile,
} from '../file-editor/session';
import type { FileSession } from '../file-editor/session';
import type { FileEdits } from '../file-editor/text-edits';
import type { CodeLocation, LocationKind } from './file-editor-lsp';

/** Goes to a place in the project, or says if Code can't show it. */
export const goToLocation = (session: FileSession, target: Omit<CodeLocation, 'endColumn'>) => {
  const { view } = session;

  if (!view) return;

  if (target.path === session.path) {
    recordJump(session.folder, cursorJump(session, view));
    goToLine(view, target.line, target.column);

    return;
  }

  // Opening the other file records the jump. Git-ignored files, like node_modules, stay out of Code.
  if (!session.navigation.openFile(target.path, target.line, target.column))
    session.announce(`Defined in ${target.path}`);
};

// Another file opens in the pane with the keys, so an answer that comes after they've left this one
// would open there.
const leftSince = (view: EditorView, hadFocus: boolean) => hadFocus && !view.hasFocus;

/** What a language server can do for the file showing, from a key or the palette. */
export const goToLocationHere = async (session: FileSession, kind: LocationKind) => {
  const { view } = session;

  if (!view) return;

  const hadFocus = view.hasFocus;

  await languageServerReady(session);

  const { findLocation } = await loadLanguageServer();
  const found = await findLocation(view, session.folder, kind);

  if (leftSince(view, hadFocus)) return;

  if (typeof found === 'string') session.announce(found);
  else if (found) goToLocation(session, found);
};

/** One other use goes straight to it, as LazyVim's does, and more open a picker. */
export const findReferencesHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  const hadFocus = view.hasFocus;

  session.announce('Finding references…');

  await languageServerReady(session);

  const { findReferences } = await loadLanguageServer();
  const found = await findReferences(view, session.folder, session.path);
  const name = view.state.wordAt(view.state.selection.main.head);

  if (found === undefined) return;

  if (leftSince(view, hadFocus)) {
    session.publish({ message: undefined });

    return;
  }

  if (typeof found === 'string') {
    session.announce(found);

    return;
  }

  const [first] = found;

  if (!first) {
    session.announce('No other references');

    return;
  }

  session.publish({ message: undefined });

  if (found.length === 1) goToLocation(session, first);
  else if (
    !session.navigation.showEditorDialog({
      kind: 'references',
      folder: session.folder,
      name: name ? view.state.sliceDoc(name.from, name.to) : 'this',
      locations: found,
      onOpen: (target) => goToLocation(session, target),
    })
  )
    session.announce(`${found.length} references`);
};

// What a language server answered, against the files as they were then.
const planEdits = async (session: FileSession, doc: Text, all: FileEdits[]) => ({
  doc,
  here: all.find(({ path }) => path === session.path),
  ...(await readForEdits(
    session.files,
    all.filter(({ path }) => path !== session.path),
  )),
});

type PlannedEdits = Awaited<ReturnType<typeof planEdits>>;

const changesIn = (doc: Text, edits: FileEdits['edits']) =>
  edits.map(({ range, newText }) => ({
    from: doc.line(range.start.line + 1).from + range.start.character,
    to: doc.line(range.end.line + 1).from + range.end.character,
    insert: newText,
  }));

// The file showing changes in place, like any edit. Others are written, through the same checks as
// any save, since the server's copy of them is what's on disk. One with unsaved edits stops it all,
// since the server's positions don't match it, and so does this one changing since it answered.
const applyFileEdits = async (session: FileSession, view: EditorView, plan: PlannedEdits) => {
  const { doc, here, ready, unreadable } = plan;

  // A tab left since keeps its old state, so that alone wouldn't show it.
  if (!view.dom.isConnected || view.state.doc !== doc)
    return 'This file changed meanwhile, so nothing’s changed';

  const unsaved = ready.find(({ path }) => isDraftDirty(draftKey(session.folder, path)));

  if (unsaved) return `Save ${unsaved.path} first, since this would change it too`;

  const wasSaved = doc.eq(session.saved);

  if (here) view.dispatch({ changes: changesIn(doc, here.edits) });

  const edited = view.state.doc;
  const writes = trackWrites(session.files);
  const failed = [...unreadable, ...(await saveFileEdits(session.folder, writes.files, ready))];
  const typedSince = view.state.doc !== edited;

  // The files on disk only agree once this one's there too. If it had edits of its own, those are
  // still the owner's to save.
  if ((ready.length || unreadable.length) && wasSaved) await saveFile(session);

  // Undo would take typing done since with it. A formatter's lines on save are part of the change.
  const after = view.state.doc;

  if (!typedSince && (after === edited || after.eq(session.saved)))
    offerFileUndo(session, { others: writes.undoable(ready), before: doc, wasSaved }, after);

  return failed.length ? `Couldn't change ${failed.join(', ')}` : undefined;
};

const loadRefactoring = () => import('./refactor');

const applyAndSay = async (
  session: FileSession,
  view: EditorView,
  plan: PlannedEdits,
  done: string,
) => session.announce((await applyFileEdits(session, view, plan)) ?? done);

export const renameHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  const [{ prepareRename, renameEdits }, { openRenameBox }] = await Promise.all([
    loadRefactoring(),
    import('./rename-box'),
  ]);

  const { doc: asked, selection } = view.state;
  const name = await prepareRename(view);

  if (name.problem !== undefined) {
    session.announce(name.problem);

    return;
  }

  // The server can take a while, and the box would name one thing and rename what's there now.
  if (view.state.doc !== asked || !view.state.selection.eq(selection)) return;

  openRenameBox(view, {
    name: name.text,
    pos: name.from,
    onRename: async (next) => {
      const { doc } = view.state;
      const edits = await renameEdits(view, session.folder, next);

      if (typeof edits === 'string') session.announce(edits);
      else
        await applyAndSay(
          session,
          view,
          await planEdits(session, doc, edits),
          edits.length > 1 ? `Renamed in ${edits.length} files` : 'Renamed',
        );
    },
  });
};

export const codeActionsHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  const { codeActions } = await loadRefactoring();
  const { doc } = view.state;
  const actions = await codeActions(view, session.folder);

  if (typeof actions === 'string') {
    session.announce(actions);

    return;
  }

  // Now, since the picker can stay open as long as the owner likes.
  const plans = await Promise.all(actions.map(({ edits }) => planEdits(session, doc, edits)));

  session.navigation.showEditorDialog({
    kind: 'actions',
    actions: actions.map(({ title }, index) => ({
      title,
      run: () => void applyAndSay(session, view, plans[index] as PlannedEdits, title),
    })),
  });
};

// The server answers even when there's nothing to do, with an edit to what's already there. Making
// it would be a change to undo that changed nothing.
const alreadyOrganized = (doc: Text, here: FileEdits | undefined) =>
  Boolean(here && ChangeSet.of(changesIn(doc, here.edits), doc.length).apply(doc).eq(doc));

export const organizeImportsHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  const { organizeImportsEdits } = await loadRefactoring();
  const { doc } = view.state;
  const edits = await organizeImportsEdits(view, session.folder);

  if (typeof edits === 'string') {
    session.announce(edits);

    return;
  }

  const plan = await planEdits(session, doc, edits);

  if (edits.length === 1 && alreadyOrganized(doc, plan.here))
    session.announce('Imports are already organized');
  else await applyAndSay(session, view, plan, 'Imports organized');
};

export const showSignatureHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  await languageServerReady(session);

  const { showSignature } = await loadLanguageServer();
  const message = await showSignature(view);

  if (message) session.announce(message);
};

export const showHoverHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  await languageServerReady(session);

  const { showHover } = await loadLanguageServer();
  const message = await showHover(view);

  if (message) session.announce(message);
};

export const jumpToErrorHere = async (session: FileSession, direction: 'next' | 'previous') => {
  const { view } = session;

  if (!view) return;

  const { jumpToError } = await loadLanguageServer();

  if (!jumpToError(view, direction)) session.announce('No errors here');
};

/** Whether there's an error at the cursor. With no server loaded yet, nothing could have found one. */
export const hasErrorHere = ({ view }: FileSession) =>
  Boolean(view && loadedLanguageServer()?.errorAtCursor(view));

/** The error here becomes a comment for the next message, so the agent gets it with its code. */
export const sendErrorHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  const { errorAtCursor } = await loadLanguageServer();
  const error = errorAtCursor(view);

  if (!error) {
    session.announce('No error on this line');

    return;
  }

  const first = view.state.doc.lineAt(error.from).number;
  const last = view.state.doc.lineAt(error.to).number;

  addLines(session, { first, last, note: error.message });
  session.announce('Added to your next message');
};
