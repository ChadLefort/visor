import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { addSnippet, dismissSent, snippetLocation } from '@visor/editor/comments/snippets';
import type { AgentCard, SentCard, ThreadReply } from '@visor/editor/host';
import type { AgentComment } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { toast } from '@visor/ui/toast';
import { CircleCheck, MessageSquare, Reply } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';

import { conversation, keyed } from '@/web/data/conversations';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { refreshDashboard, updateDashboard } from '@/web/data/update-dashboard';
import { Avatar } from '@/web/profile/Avatar';
import { Markdown } from '@/web/shared/markdown/Markdown';
import { ReviewCommentCard, ReviewCommentEditor } from '@/web/shared/review/Comment';
import { useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

import { sendToConversation } from './ask-agent';
import {
  type AgentCommentChange,
  agentCommentChanges,
  AgentCommentChangeSchema,
  agentLabel,
  applyCommentChange,
  resolvedStatus,
} from './comment-threads';
import { openConversation } from './open-conversation';

const QUOTE_LENGTH = 80;

// Enough of a comment to name its thread in the message that answers it.
const quoted = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();

  return line.length > QUOTE_LENGTH ? `${line.slice(0, QUOTE_LENGTH - 1)}…` : line;
};

// Who said each reply, with the same faces as the conversation.
const Replies: FC<{ replies: ThreadReply[] }> = ({ replies }) =>
  replies.length > 0 && (
    <ol className="review-comment-replies" aria-label="Replies">
      {replies.map(({ id, by, text }) => (
        <li key={id} className="review-comment-reply">
          {by === 'agent' ? (
            <span className="message-avatar agent-avatar">
              <SentinelMark />
            </span>
          ) : (
            <Avatar />
          )}
          <div className="review-comment-reply-body">
            <strong className="review-comment-reply-author">
              {by === 'agent' ? 'Visor' : 'You'}
            </strong>
            <Markdown className="review-comment-text" text={text} />
          </div>
        </li>
      ))}
    </ol>
  );

// Back to where the thread is being talked through, while it's still open.
const ConversationButton: FC<{ conversationKey: string }> = ({ conversationKey }) => {
  const navigate = useNavigate();
  const client = useQueryClient();

  return (
    <Button
      className="button button-quiet"
      onPress={() => openConversation(navigate, client, conversationKey)}
    >
      <MessageSquare size={15} aria-hidden="true" /> Conversation
    </Button>
  );
};

type Replied = { id: string; path: string; line: number; text: string };

type Addressee = { key: string; summary: string };

// A reply is a comment like any other, waiting as a chip or sent now, that names its thread.
const useReplyBox = (
  folder: string,
  root: Replied,
  to: Addressee | undefined,
  done?: () => void,
) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  // A reply sent now moves to its conversation, where the answer comes.
  const send = useMutation({
    retry: false,
    mutationFn: (addressee: Addressee) => sendToConversation(client, folder, addressee, ''),
    onSuccess: (_, addressee) => openConversation(navigate, client, addressee.key),
    // The reply waits with the next message. No Try again: one that went would go twice.
    onError: (error) => toast.error("Couldn't send the reply now", { error }),
  });

  const add = (note: string) => {
    addSnippet(folder, {
      path: root.path,
      line: root.line,
      text: '',
      note: note.trim(),
      replyTo: { id: root.id, text: quoted(root.text) },
    });
    setOpen(false);
    done?.();
  };

  const box = open && (
    <ReviewCommentEditor
      label={`Reply on ${root.path}:${root.line}`}
      initialText=""
      saveLabel="Add to next message"
      compact
      onSave={add}
      {...(to && {
        send: {
          label: 'Send now',
          onSend: (note: string) => {
            add(note);
            send.mutate(to);
          },
        },
      })}
      onCancel={() => {
        setOpen(false);
        done?.();
      }}
    />
  );

  const button = (
    <Button className="button button-quiet" onPress={() => setOpen(true)}>
      <Reply size={15} aria-hidden="true" /> Reply
    </Button>
  );

  return { box, button };
};

type SentCommentCardProps = SentCard & {
  folder: string;
  onDismiss: () => void;
  onDone?: () => void;
};

/** A comment the owner sent, showing whether the agent's dealt with it and what it said. */
export const SentCommentCard: FC<SentCommentCardProps> = ({
  folder,
  comment,
  thread,
  onDismiss,
  onDone,
}) => {
  const root = { id: comment.id, path: comment.path, line: comment.line, text: comment.note ?? '' };
  const to = comment.sentKey ? { key: comment.sentKey, summary: comment.sentTo } : undefined;
  const reply = useReplyBox(folder, root, to, onDone);
  // Once the agent has answered there's something to answer back to, while it's still open.
  const answered = !thread.resolved && thread.replies.some(({ by }) => by === 'agent');

  return (
    <ReviewCommentCard
      label={snippetLocation(comment)}
      text={comment.note ?? ''}
      status={resolvedStatus(thread) ?? `Sent to ${comment.sentTo}`}
      resolved={Boolean(thread.resolved)}
      actions={
        !thread.resolved &&
        to && (
          <>
            {answered && reply.button}
            <ConversationButton conversationKey={to.key} />
          </>
        )
      }
      onDelete={onDismiss}
      deleteLabel="Dismiss"
    >
      <Replies replies={thread.replies} />
      {reply.box}
    </ReviewCommentCard>
  );
};

// Resolving or dismissing shows at once, and a refused change puts the comment back with a toast.
// The owner's replies in a dismissed thread go only once the server has dismissed it.
const useAgentCommentChange = (folder: string, key: string) => {
  const { push } = useOptimisticChanges({
    mutationKey: agentCommentChanges(key),
    schema: AgentCommentChangeSchema,
    send: ({ action, id }: AgentCommentChange) =>
      call(conversation['code-comment'].$post({ ...keyed(key), json: { action, id } })),
    confirm: async (client, change) => {
      if (change.action === 'dismiss') dismissSent(folder, change.id);

      await client.cancelQueries({ queryKey: DASHBOARD_KEY, exact: true });
      updateDashboard(client, (dashboard) => ({
        ...dashboard,
        tickets: dashboard.tickets.map((item) => applyCommentChange(item, change)),
        ...(dashboard.chats && {
          chats: dashboard.chats.map((item) => applyCommentChange(item, change)),
        }),
      }));
    },
    failed: ({ action, label }) => `${action} the comment on ${label}`,
    retry: true,
    refresh: (client) => refreshDashboard(client, { conversation: key, streamed: true }),
  });

  return (action: AgentCommentChange['action'], comment: AgentComment) =>
    push({
      key,
      action,
      id: comment.id,
      label: agentLabel(comment),
      at: new Date().toISOString(),
    });
};

type AgentCommentCardProps = AgentCard & {
  folder: string;
  onDone?: () => void;
};

const ResolveButton: FC<{ onPress: () => void }> = (props) => (
  <Button className="button button-quiet" {...props}>
    <CircleCheck size={15} aria-hidden="true" /> Resolve
  </Button>
);

/** A comment the agent left, for the owner to reply to, resolve or dismiss. */
export const AgentCommentCard: FC<AgentCommentCardProps> = ({
  folder,
  comment,
  conversation,
  thread,
  onDone,
}) => {
  const root = { id: comment.id, path: comment.path, line: comment.endLine, text: comment.text };
  const reply = useReplyBox(folder, root, conversation, onDone);
  const change = useAgentCommentChange(folder, conversation.key);

  const actions: ReactNode = !thread.resolved && (
    <>
      {reply.button}
      <ConversationButton conversationKey={conversation.key} />
      <ResolveButton
        onPress={() => {
          change('resolve', comment);
          onDone?.();
        }}
      />
    </>
  );

  return (
    <ReviewCommentCard
      agent
      label={agentLabel(comment)}
      text={comment.text}
      status={resolvedStatus(thread)}
      resolved={Boolean(thread.resolved)}
      actions={actions}
      onDelete={() => {
        change('dismiss', comment);
        onDone?.();
      }}
      deleteLabel="Dismiss"
    >
      <Replies replies={thread.replies} />
      {reply.box}
    </ReviewCommentCard>
  );
};
