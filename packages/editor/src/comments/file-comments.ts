import type { Text } from '@codemirror/state';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import type { AgentComment } from '@visor/shared/chats/ticket';
import { commentEndLine, commentLine } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';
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
  snippetFrom,
  whileSending,
} from './snippets';
import type { NewSnippet } from './snippets';

const addToMessage = ({ native, folder: directory }: FileSession, added: NewSnippet) => {
  const snippet = native && snippetFrom(added);

  if (snippet) native.attach(directory, snippet);
  else if (!native) addSnippet(directory, added);
};

export const addSelection = (session: FileSession, view: EditorView, text: string) => {
  const line = view.state.doc.lineAt(view.state.selection.main.from).number;

  addToMessage(session, { path: session.path, line, text });
};

const hostNode = (session: FileSession, id: string, className: string) => {
  const host = session.commentHosts.get(id) ?? document.createElement('div');

  host.className = className;
  host.dataset.fileEditorComment = '';
  session.commentHosts.set(id, host);

  return host;
};

export const reviewHost = (session: FileSession, id: string) =>
  hostNode(session, id, 'file-editor-comment file-review-slot');

export const commentHost = (session: FileSession, id: string) =>
  hostNode(session, id, 'review-line-thread file-editor-comment');

const commentsInFile = ({ folder: directory, path, status }: FileSession) =>
  [
    ...pendingSnippets(directory),
    ...sentComments(directory).filter(({ replyTo }) => !replyTo),
  ].filter(
    (item) => item.path === path && item.note && !item.oldSide && item.id !== status.commenting?.id,
  );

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

export const placeComments = (session: FileSession) => {
  const { view, status, folder: directory } = session;

  if (!view) return;

  if (sentComments(directory).some(({ id }) => id === status.commenting?.id)) {
    closeComment(session);

    return;
  }

  const editing = status.commenting;
  const drawn = session.native?.sheets ? [] : commentsInFile(session);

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

  const gutter = view.dom.querySelector<HTMLElement>('.cm-gutters')?.offsetWidth ?? 0;

  view.dom.style.setProperty('--comment-gutter', `${gutter}px`);
};

// Re-place widgets when line count changes because CodeMirror widgets can drift or drop with a
// deleted line. Twin-pane edits already moved shared snippets, leaving per-session agentLines and box.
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

const composeNatively = (
  { native, view, folder: directory, path }: FileSession,
  { first, last, note, whole }: NonNullable<FileEditorStatus['commenting']>,
) => {
  if (!native?.sheets) return false;

  if (view) {
    native.sheets.compose({
      folder: directory,
      path,
      first,
      last,
      text: whole ? '' : lineText(view.state.doc, first, last),
      note,
      ...(whole ? { whole } : {}),
    });
  }

  return true;
};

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

const lastLineWithText = (doc: Text) => {
  let line = doc.lines;

  while (line > 1 && !doc.line(line).text.trim()) line -= 1;

  return line;
};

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

export const noteWriting = (session: FileSession, text: string) => {
  session.writing = text;
};

export const closeComment = (session: FileSession) => {
  openComment(session, undefined);
  session.view?.focus();
};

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

  if (snippet) addToMessage(session, snippet);
};

const holdLines = (session: FileSession, lines: AddedLines) => {
  const snippet = snippetOf(session, lines);

  if (snippet) addSnippet(session.folder, snippet);
};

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
  } catch (error) {
    keepOnFailure?.();
    session.announce(`${errorText(error)}. It's waiting as a chip.`);
  }
};

const sendFromBox = async (session: FileSession, note: string, key?: string) => {
  const box = fromBox(session, note);
  const written = box && snippetOf(session, box);
  const comment = written && snippetFrom(written);

  if (!comment) return;

  const summary = await whileSending(comment.id, session.agent.sendComment(comment, key));

  session.announce(`Sent to ${summary}`);
};

export const sendComment = (session: FileSession, note: string, key?: string) => {
  if (session.native) return sendFromBox(session, note, key);

  const lines = fromBox(session, note);

  if (!lines) return undefined;

  addLines(session, lines);
  closeComment(session);
  void announceAsk(session, () => session.agent.sendComments(key));

  return undefined;
};

export const startChatFromComment = (session: FileSession, note: string) => {
  if (session.native) return sendFromBox(session, note);

  const lines = fromBox(session);

  if (!lines) return undefined;

  const box = fromBox(session, note);
  const written = box && snippetOf(session, box);

  closeComment(session);
  addLines(session, lines);

  session.agent.startChat(note.trim()).then(
    (summary) => session.announce(`Started a chat: ${summary}`),
    (error: unknown) => {
      if (written) addSnippet(session.folder, written);

      session.announce(`${errorText(error)}. It's waiting as a chip.`);
    },
  );

  return undefined;
};

export const askOrOpenBox = (
  session: FileSession,
  question: string,
  first: number,
  last: number,
) => {
  if (session.agent.target()) {
    const written = snippetOf(session, { first, last, note: question });

    holdLines(session, { first, last });
    void announceAsk(
      session,
      () => session.agent.ask(question),
      () => {
        if (written) addSnippet(session.folder, written);
      },
    );
  } else openNewComment(session, { id: crypto.randomUUID(), first, last, note: question });
};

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
