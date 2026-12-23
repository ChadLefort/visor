import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { Move } from '@visor/cli-shared/navigation/moves';
import type { CommentChange } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeComment } from '@visor/shared/code/comments';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import type { SentTo } from '@visor/shared/comment-threads/sent-comments';
import {
  agentRoot,
  applyCommentChange,
  replyComment,
  sentRoot,
  takesReply,
} from '@visor/shared/comment-threads/threads';
import type { AgentCard, Replied, SentCard } from '@visor/shared/comment-threads/threads';
import { withConversations } from '@visor/shared/home/dashboard';

import { changeComment } from '../backend/actions';
import { useDashboardCache } from '../backend/live';
import { useChatStore } from '../screen/store';
import type { ChatStore } from '../screen/store';

const BACK = { pane: 'transcript' } as const;

const useCommentChange = (folder: string) => {
  const { chats } = useApp();
  const { update } = useDashboardCache();
  const store = useChatStore();
  const run = useRun();

  return (key: string, change: CommentChange) =>
    run(async () => {
      await changeComment(chats, key, change);

      if (change.action === 'dismiss') store.getState().dismissSent(folder, change.id);

      const at = new Date().toISOString();

      update((dashboard) =>
        withConversations(dashboard, (item) => applyCommentChange(item, { ...change, key, at })),
      );
    });
};

const threadMoves = (store: ChatStore) => ({
  reply: (root: Replied, to: SentTo): Move => ({
    key: 'R',
    label: 'Reply',
    run: () =>
      store.getState().edit({
        what: 'comment',
        id: `reply ${root.id}`,
        on: { id: crypto.randomUUID(), ...replyComment(root, '') },
        to,
        back: BACK,
      }),
  }),
  conversation: (key: string): Move => ({
    key: 'o',
    label: 'Conversation',
    run: () => store.getState().openChat(key),
  }),
});

const waitingMoves = (store: ChatStore, ticket: Ticket, comment: CodeComment): Move[] => {
  const { edit, dropComment } = store.getState();
  const { id, note } = comment;

  return [
    {
      key: 'e',
      label: 'Edit',
      run: () => edit({ what: 'comment', id, on: comment, to: ticket, back: BACK }, note),
    },
    { key: 'x', label: 'Remove', run: () => dropComment(ticket.key, id) },
  ];
};

export const useCardMoves = (ticket: Ticket) => {
  const store = useChatStore();
  const folder = conversationDirectory(ticket) ?? '';
  const change = useCommentChange(folder);
  const { reply, conversation } = threadMoves(store);

  return {
    waiting: (comment: CodeComment) => waitingMoves(store, ticket, comment),
    sent: ({ comment, thread }: SentCard): Move[] => {
      const { id, sentKey, sentTo } = comment;

      return [
        ...(sentKey && takesReply('owner', thread, true)
          ? [reply(sentRoot(comment), { key: sentKey, summary: sentTo })]
          : []),
        ...(sentKey && !thread.resolved ? [conversation(sentKey)] : []),
        { key: 'x', label: 'Dismiss', run: () => store.getState().dismissSent(folder, id) },
      ];
    },
    agent: ({ comment, conversation: from, thread }: AgentCard): Move[] => {
      const act = (action: CommentChange['action']) => () =>
        change(from.key, { action, id: comment.id });

      return [
        ...(thread.resolved
          ? []
          : [
              reply(agentRoot(comment), from),
              conversation(from.key),
              { key: 'c', label: 'Resolve', run: act('resolve') },
            ]),
        { key: 'x', label: 'Dismiss', run: act('dismiss') },
      ];
    },
  };
};
