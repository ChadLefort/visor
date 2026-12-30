import { snippetLocation } from '@visor/shared/code/review';
import type { SentComment } from '@visor/shared/comment-threads/sent-comments';
import type { AgentCard, SentCard } from '@visor/shared/comment-threads/threads';
import { useEffect } from 'react';
import type { FC } from 'react';
import { createPortal } from 'react-dom';

import type { FileEditorStatus, FileSession } from '../file-editor/session';
import { useEditorHost } from '../host';
import type { NativeComments } from '../host';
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
import { useIsSending, usePendingSnippets } from './snippets';
import { markThreads } from './thread-marks';

type CommentsProps = { session: FileSession; editing: FileEditorStatus['commenting'] };

type Written = Pick<SentComment, 'id' | 'path' | 'note' | 'oldSide'>;

const isShownHere = (session: FileSession, { path, note, oldSide }: Written) =>
  path === session.path && Boolean(note) && !oldSide;

const EditorBox: FC<CommentsProps> = ({ session, editing }) => {
  const { CommentEditor } = useEditorHost();
  const isSending = useIsSending(editing?.id);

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
      directory={session.folder}
      label={`Comment on ${location}`}
      initialText={editing.note}
      isSending={isSending}
      sendTo={editing.sendTo}
      onSendTo={(sendTo) => session.publish({ commenting: { ...editing, sendTo } })}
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

const NativeThreads: FC<NativeThreadsProps> = ({ session, native, sent, agent }) => {
  const marked = Boolean(native.sheets);

  useEffect(() => {
    const here = {
      sent: sent.filter(({ comment }) => isShownHere(session, comment)),
      agent: agent.filter(({ comment }) => comment.path === session.path),
    };

    native.show(session.folder, session.path, here);

    if (!marked) return;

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
  }, [session, native, marked, sent, agent]);

  return null;
};

export const FileEditorComments: FC<CommentsProps> = ({ session, editing }) => {
  const { DirectoryComments } = useEditorHost();
  const { native } = session;

  return (
    <DirectoryComments folder={session.folder}>
      {({ sent, agent }) => (
        <>
          {native && <NativeThreads session={session} native={native} sent={sent} agent={agent} />}
          {!native?.sheets && (
            <CommentsHere session={session} editing={editing} sent={sent} agent={agent} />
          )}
        </>
      )}
    </DirectoryComments>
  );
};
