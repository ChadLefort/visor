import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';

import { useDashboardPart } from '../backend/live';
import { useChat } from '../screen/store';
import { waitingReply } from './diff-cards';

export const useWaitingReplies = ({ key: open }: Ticket) => {
  const attached = useChat((state) => state.attached);
  const conversations = useDashboardPart(conversationsOf) ?? [];

  const elsewhere = (key: string) =>
    key === open ? undefined : (conversations.find((chat) => chat.key === key)?.summary ?? key);

  return (thread: string) =>
    Object.entries(attached).flatMap(([key, { comments }]) =>
      comments
        .filter(({ replyTo }) => replyTo?.id === thread)
        .map((comment) => waitingReply(comment, elsewhere(key))),
    );
};
