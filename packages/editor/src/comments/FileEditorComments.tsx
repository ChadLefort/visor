import { type FC, useEffect } from 'react';
import { createPortal } from 'react-dom';

import type { FileEditorStatus, FileSession } from '../file-editor/session';
import { type AgentCard, type NativeComments, type SentCard, useEditorHost } from '../host';
import {
  closeComment,
  commentHost,
  deleteComment,
  dismissComment,
  editComment,
  noteWriting,
  placeAgentComments,
  saveComment,
  sendComment,
  startChatFromComment,
} from './file-comments';
import { snippetLocation } from './review';
import { type SentComment, sentComments, usePendingSnippets } from './snippets';
import { markThreads } from './thread-markers';

type CommentsProps = { session: FileSession; editing: FileEditorStatus['commenting'] };

// A comment on this file with something to say, and not on the old side of a change.
type Written = Pick<SentComment, 'id' | 'path' | 'note' | 'oldSide'>;

const isShownHere = (session: FileSession, { path, note, oldSide }: Written) =>
  path === session.path && Boolean(note) && !oldSide;

const EditorBox: FC<CommentsProps> = ({ session, editing }) => {
  const { CommentEditor } = useEditorHost();

  if (!editing) return null;

  const location = snippetLocation({
    path: session.path,
    line: editing.first,
    text: '',
    endLine: editing.last,
    whole: editing.whole,
  });

  return createPortal(
    <CommentEditor
      folder={session.folder}
      label={`Comment on ${location}`}
      initialText={editing.note}
      onChange={(note) => noteWriting(session, note)}
      onSave={(note) => saveComment(session, note)}
      onSend={(note, key) => sendComment(session, note, key)}
      onStartChat={(note) => startChatFromComment(session, note)}
      onCancel={() => closeComment(session)}
    />,
    commentHost(session, editing.id),
    editing.id,
  );
};

type AgentCardsProps = { session: FileSession; cards: readonly AgentCard[] };

const AgentCards: FC<AgentCardsProps> = ({ session, cards }) => {
  const { AgentCommentCard } = useEditorHost();

  return cards.map(({ comment, conversation, thread }) =>
    createPortal(
      <AgentCommentCard
        folder={session.folder}
        comment={comment}
        conversation={conversation}
        thread={thread}
        onDone={() => session.view?.focus()}
      />,
      commentHost(session, comment.id),
      comment.id,
    ),
  );
};

type CommentsHereProps = CommentsProps & { sent: SentCard[]; agent: AgentCard[] };

const CommentsHere: FC<CommentsHereProps> = ({ session, editing, sent, agent }) => {
  const { CommentCard, SentCommentCard } = useEditorHost();
  const waiting = usePendingSnippets(session.folder);
  const agentHere = agent.filter(({ comment }) => comment.path === session.path);

  const here = (comment: Written) => isShownHere(session, comment) && comment.id !== editing?.id;

  useEffect(() => {
    placeAgentComments(
      session,
      agentHere.map(({ comment }) => comment),
    );
  }, [session, agentHere]);

  return (
    <>
      <EditorBox session={session} editing={editing} />
      {waiting
        .filter(here)
        .map((snippet) =>
          createPortal(
            <CommentCard
              label={snippetLocation(snippet)}
              text={snippet.note ?? ''}
              onEdit={() => editComment(session, snippet)}
              onDelete={() => deleteComment(session, snippet)}
            />,
            commentHost(session, snippet.id),
            snippet.id,
          ),
        )}
      {sent
        .filter(({ comment }) => here(comment))
        .map(({ comment, thread }) =>
          createPortal(
            <SentCommentCard
              folder={session.folder}
              comment={comment}
              thread={thread}
              onDismiss={() => dismissComment(session, comment.id)}
              onDone={() => session.view?.focus()}
            />,
            commentHost(session, comment.id),
            comment.id,
          ),
        )}
      <AgentCards session={session} cards={agentHere} />
    </>
  );
};

type NativeThreadsProps = {
  session: FileSession;
  native: NativeComments;
  sent: SentCard[];
  agent: AgentCard[];
};

// Only a marker on the lines each thread starts on; the hosting app draws the threads.
const NativeThreads: FC<NativeThreadsProps> = ({ session, native, sent, agent }) => {
  useEffect(() => {
    const here = {
      sent: sent.filter(({ comment }) => isShownHere(session, comment)),
      agent: agent.filter(({ comment }) => comment.path === session.path),
    };

    native.show(session.folder, session.path, here, sentComments(session.folder));
    session.view?.dispatch({
      effects: markThreads([
        ...here.sent.map(({ comment, thread }) => ({
          id: comment.id,
          line: comment.whole ? 1 : comment.line,
          resolved: Boolean(thread.resolved),
        })),
        ...here.agent.map(({ comment, thread }) => ({
          id: comment.id,
          line: comment.line,
          resolved: Boolean(thread.resolved),
        })),
      ]),
    });
  }, [session, native, sent, agent]);

  return null;
};

/** The comments on this file and the box for writing one, drawn among its lines as in a diff. */
export const FileEditorComments: FC<CommentsProps> = ({ session, editing }) => {
  const { FolderComments } = useEditorHost();
  const { native } = session;

  return (
    <FolderComments folder={session.folder}>
      {({ sent, agent }) =>
        native ? (
          <NativeThreads session={session} native={native} sent={sent} agent={agent} />
        ) : (
          <CommentsHere session={session} editing={editing} sent={sent} agent={agent} />
        )
      }
    </FolderComments>
  );
};
