import { Transaction } from '@codemirror/state';
import type { EditorView, ViewUpdate } from '@codemirror/view';

import type { FileSession } from './session';
import { fileEditorState, fromTwin } from './setup';

export const isFromTwin = (update: ViewUpdate) =>
  update.transactions.some((transaction) => transaction.annotation(fromTwin));

/**
 * Left out of the other's undo, which only takes back what was done in that pane. The edit filters
 * already had their say here, so they don't run again on the copy, nor does read-only stop it.
 */
export const passToTwin = ({ twin }: FileSession, update: ViewUpdate) => {
  if (!update.docChanged || isFromTwin(update)) return;

  twin?.view?.dispatch({
    changes: update.changes,
    annotations: [fromTwin.of(true), Transaction.addToHistory.of(false)],
    filter: false,
  });
};

export const bothPanes = (session: FileSession) =>
  session.twin ? [session, session.twin] : [session];

export const stateFromTwin = (session: FileSession, view: EditorView) =>
  fileEditorState({
    path: session.path,
    text: view.state.doc.toString(),
    theme: session.theme,
    vim: session.vim,
    readOnly: session.readOnly,
  });

export const joinTwin = (session: FileSession, twin: FileSession) => {
  session.twin = twin;
  twin.twin = session;
  session.saved = twin.saved;
  session.revision = twin.revision;
  session.crlf = twin.crlf;
  session.mixedEndings = twin.mixedEndings;
  session.status = { ...session.status, commenting: undefined };
};

export const leaveTwin = (session: FileSession) => {
  if (session.twin) session.twin.twin = undefined;

  session.twin = undefined;
};
