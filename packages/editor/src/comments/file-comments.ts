import type { Text } from '@codemirror/state';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import { type CodeComment, commentEndLine, commentLine } from '@visor/shared/code/comments';
import type { AgentComment } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';

import { lineBelowFold } from '../file-editor/folds';
import { markCommentLines } from '../file-editor/gutter';
import type { FileEditorStatus, FileSession } from '../file-editor/session';
import { isFromTwin } from '../file-editor/twin';
import { reviewLines } from '../review/field';
import { leaveVisual } from '../vim/file-editor-vim';
import { lineText, selectedLines, setCommentPlaces } from './comments';
import {
  addSnippet,
  dismissSent,
  moveComments,
  pendingSnippets,
  removeSnippets,
  sentComments,
} from './snippets';

export const addSelection = (session: FileSession, view: EditorView, text: string) => {
  const line = view.state.doc.lineAt(view.state.selection.main.from).number;

  addSnippet(session.folder, { path: session.path, line, text });
};

/** Where a change's old text and buttons are drawn among the lines. */
export const reviewHost = (session: FileSession, id: string) => {
  const host = session.commentHosts.get(id) ?? document.createElement('div');

  host.className = 'file-editor-comment file-review-slot';
  host.dataset.fileEditorComment = '';
  session.commentHosts.set(id, host);

  return host;
};

export const commentHost = (session: FileSession, id: string) => {
  const host = session.commentHosts.get(id) ?? document.createElement('div');

  // The same look as a comment in a diff.
  host.className = 'review-line-thread file-editor-comment';
  host.dataset.fileEditorComment = '';
  session.commentHosts.set(id, host);

  return host;
};

// The comments drawn in this file, waiting or sent. The one being edited is the box instead. A
// sent reply shows in its thread and a diff's old side has no line here.
const commentsInFile = ({ folder, path, status }: FileSession) =>
  [...pendingSnippets(folder), ...sentComments(folder).filter(({ replyTo }) => !replyTo)].filter(
    (item) => item.path === path && item.note && !item.oldSide && item.id !== status.commenting?.id,
  );

/** The agent's comments on this file. Only the page holds them, so the page says when they change. */
export const placeAgentComments = (
  session: FileSession,
  comments: Pick<AgentComment, 'id' | 'endLine'>[],
) => {
  const known = session.agentLines;
  const lines = new Map(comments.map(({ id, endLine }) => [id, known.get(id) ?? endLine]));

  if (lines.size === known.size && [...lines.keys()].every((id) => known.has(id))) return;

  session.agentLines = lines;
  placeComments(session);
};

// Comments on this file, and the box if one's open, each under its last line.
export const placeComments = (session: FileSession) => {
  const { view, status } = session;

  if (!view) return;

  const editing = status.commenting;
  // An app that draws comments itself has only markers beside the lines.
  const drawn = session.native ? [] : commentsInFile(session);

  const places = drawn
    .map((item) => ({ id: item.id, line: item.whole ? 0 : commentEndLine(item) }))
    .concat([...session.agentLines].map(([id, line]) => ({ id, line })))
    .concat(editing ? [{ id: editing.id, line: editing.whole ? 0 : editing.last }] : [])
    .map(({ id, line }) => ({
      id,
      line: lineBelowFold(view.state, line),
      host: commentHost(session, id),
    }))
    .concat(
      reviewLines(view.state).map(({ id, line }) => ({
        id,
        line: lineBelowFold(view.state, line),
        host: reviewHost(session, id),
      })),
    );

  view.dispatch({
    effects: [
      setCommentPlaces.of(places),
      ...(editing && !editing.whole ? [markCommentLines(editing)] : []),
    ],
  });

  // Comments sit just past the gutter, however far the lines beside them scroll.
  const gutter = view.dom.querySelector<HTMLElement>('.cm-gutters')?.offsetWidth ?? 0;

  view.dom.style.setProperty('--comment-gutter', `${gutter}px`);
};

// Edits above a comment keep the line it names in step, followed from the start of its first line
// so a new line after it doesn't count. A widget can drift or be deleted with its line, so comments
// go back where they belong whenever the line count changes. An edit from the other pane has moved
// the comments there already, which leaves only this pane's own box.
export const followEdits = (session: FileSession, update: ViewUpdate) => {
  const { startState, state, changes } = update;
  const before = startState.doc;

  const lineNow = (line: number) =>
    state.doc.lineAt(changes.mapPos(before.line(Math.min(line, before.lines)).from, 1)).number;

  const moves = new Map<string, number>();

  for (const item of isFromTwin(update) ? [] : commentsInFile(session)) {
    const line = item.whole ? item.line : lineNow(item.line);

    if (line !== item.line) moves.set(item.id, line);
  }

  if (moves.size) moveComments(session.folder, moves);

  for (const [id, line] of session.agentLines) session.agentLines.set(id, lineNow(line));

  const editing = session.status.commenting;

  if (editing && !editing.whole && lineNow(editing.first) !== editing.first) {
    const first = lineNow(editing.first);

    session.publish({
      commenting: { ...editing, first, last: first + editing.last - editing.first },
    });
  }

  if (before.lines !== state.doc.lines) queueMicrotask(() => placeComments(session));
};

const openComment = (session: FileSession, commenting: FileEditorStatus['commenting']) => {
  session.writing = undefined;
  session.publish({ commenting });

  if (!commenting) session.view?.dispatch({ effects: markCommentLines(null) });

  placeComments(session);
};

// An app that writes comments itself gets the lines instead of the box.
const composeNatively = (
  { native, view, folder, path }: FileSession,
  { first, last, note, whole }: NonNullable<FileEditorStatus['commenting']>,
) => {
  if (!native) return false;

  if (view)
    native.compose({
      folder,
      path,
      first,
      last,
      text: whole ? '' : lineText(view.state.doc, first, last),
      note,
      ...(whole ? { whole } : {}),
    });

  return true;
};

// Opening another would drop what's being written, so that one gets finished first.
const openNewComment = (
  session: FileSession,
  commenting: NonNullable<FileEditorStatus['commenting']>,
) => {
  if (composeNatively(session, commenting)) return;

  if (session.status.commenting) {
    session.view?.dom.querySelector<HTMLElement>('[data-file-editor-comment] .cm-content')?.focus();
    session.announce('Finish or cancel this comment first');
  } else openComment(session, commenting);
};

// A file's last newline makes a blank last line, which `ag` and the like don't count.
const lastLineWithText = (doc: Text) => {
  let line = doc.lines;

  while (line > 1 && !doc.line(line).text.trim()) line -= 1;

  return line;
};

/** Opens the box under these lines, which then takes focus as it draws. All of them is the file. */
export const startComment = (session: FileSession, first: number, last: number) => {
  const whole = first === 1 && session.view && last >= lastLineWithText(session.view.state.doc);

  openNewComment(session, {
    id: crypto.randomUUID(),
    first,
    last,
    note: '',
    ...(whole ? { whole: true as const } : {}),
  });
};

/** A comment on the selected lines, or the cursor's, for what isn't using Vim's keys. */
export const commentOnSelection = (session: FileSession) => {
  if (!session.view) return;

  const { first, last } = selectedLines(session.view);

  leaveVisual(session.view);
  startComment(session, first, last);
};

export const commentOnFile = (session: FileSession) =>
  startComment(session, 1, session.view?.state.doc.lines ?? 1);

export const editComment = (session: FileSession, snippet: CodeComment) =>
  openNewComment(session, {
    id: snippet.id,
    first: snippet.line,
    last: commentEndLine(snippet),
    note: snippet.note ?? '',
    ...(snippet.whole ? { whole: true as const } : {}),
  });

/** Keeps what's typed in the box, without a redraw for each key. */
export const noteWriting = (session: FileSession, text: string) => {
  session.writing = text;
};

export const closeComment = (session: FileSession) => {
  openComment(session, undefined);
  session.view?.focus();
};

// The button that was pressed goes with its card, so focus goes back for Vim's keys.
export const deleteComment = (session: FileSession, snippet: CodeComment) => {
  removeSnippets(session.folder, [snippet]);
  session.view?.focus();
};

export const dismissComment = (session: FileSession, id: string) => {
  dismissSent(session.folder, id);
  session.view?.focus();
};

type AddedLines = { first: number; last: number; note?: string; id?: string; whole?: true };

const snippetOf = ({ view, path }: FileSession, { first, last, note, id, whole }: AddedLines) =>
  view && {
    ...(id ? { id } : {}),
    path,
    line: commentLine({ first, whole }),
    text: whole ? '' : lineText(view.state.doc, first, last),
    ...(note ? { note } : {}),
    ...(whole ? { whole } : {}),
  };

export const addLines = (session: FileSession, lines: AddedLines) => {
  const snippet = snippetOf(session, lines);

  if (snippet) addSnippet(session.folder, snippet);
};

// With the box open, the comment it's writing as the lines to add.
const fromBox = (session: FileSession, note?: string) => {
  const editing = session.status.commenting;

  return (
    editing && {
      first: editing.first,
      last: editing.last,
      ...(editing.whole ? { whole: editing.whole } : {}),
      ...(note ? { note: note.trim(), id: editing.id } : {}),
    }
  );
};

export const saveComment = (session: FileSession, note: string) => {
  const lines = fromBox(session, note);

  if (!lines) return;

  addLines(session, lines);
  closeComment(session);
  session.announce('Added to your next message');
};

const announceAsk = async (
  session: FileSession,
  asking: () => Promise<string>,
  keepOnFailure?: () => void,
) => {
  try {
    session.announce(`Asked in ${await asking()}`);
  } catch (failure) {
    keepOnFailure?.();
    session.announce(`${errorText(failure)}. It's waiting as a chip.`);
  }
};

/** Sends the comment now, with what's waiting, rather than leaving it for the next message. */
export const sendComment = (session: FileSession, note: string, key?: string) => {
  const lines = fromBox(session, note);

  if (!lines) return;

  addLines(session, lines);
  closeComment(session);
  void announceAsk(session, () => session.agent.sendComments(key));
};

// A chat is named after its first message, so here what's written goes first, as `:ask`'s does.
export const startChatFromComment = (session: FileSession, note: string) => {
  const lines = fromBox(session);

  if (!lines) return;

  const box = fromBox(session, note);
  // Now, since the file may have been left by the time this fails.
  const written = box && snippetOf(session, box);

  closeComment(session);
  addLines(session, lines);

  session.agent.startChat(note.trim()).then(
    (summary) => session.announce(`Started a chat: ${summary}`),
    (failure: unknown) => {
      // Back to the comment as written, on the same lines, with nothing lost.
      if (written) addSnippet(session.folder, written);

      session.announce(`${errorText(failure)}. It's waiting as a chip.`);
    },
  );
};

// With nowhere to send a question yet, it opens in the box, which offers to start a chat.
export const askOrOpenBox = (
  session: FileSession,
  question: string,
  first: number,
  last: number,
) => {
  if (session.agent.target()) {
    const written = snippetOf(session, { first, last, note: question });

    addLines(session, { first, last });
    // A question that didn't go stays with its lines, as written.
    void announceAsk(
      session,
      () => session.agent.ask(question),
      () => {
        if (written) addSnippet(session.folder, written);
      },
    );
  } else openNewComment(session, { id: crypto.randomUUID(), first, last, note: question });
};

/** What's selected, or the cursor's line, as a chip for the next message. */
export const addSelectionToMessage = (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  const { from, to, empty } = view.state.selection.main;

  if (empty) {
    const { number } = view.state.doc.lineAt(from);

    addLines(session, { first: number, last: number });
  } else addSelection(session, view, view.state.sliceDoc(from, to));

  leaveVisual(view);
  session.announce('Added to your next message');
};
