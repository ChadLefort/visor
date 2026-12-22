import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { conversationDirectory } from '@visor/shared/code/file-mentions';

import { useConversationPart } from '../backend/live';
import { dockHolds } from '../conversation/dock-holds';
import { runRow } from '../runs/run-row';
import { useChat, useChatStore } from '../screen/store';
import { useOpenThreads } from '../threads/useThreads';

const parentOf = ({ ticket: { runOf } }: ConversationSnapshot) =>
  runOf?.instance ? undefined : runOf?.key;

const folderOf = ({ ticket }: ConversationSnapshot) => conversationDirectory(ticket);

export const useLists = (key = '') => {
  const store = useChatStore();
  const attached = useChat((state) => state.attached[key]);
  const review = useOpenThreads(key, useConversationPart(key, folderOf));

  const shown = useConversationPart(key, (snapshot) =>
    Object.values(dockHolds(snapshot, { attached, review })).some(Boolean),
  );

  const parent = useConversationPart(key, parentOf);

  if (shown) return () => store.getState().openDock();

  return parent && key ? () => store.getState().openChat(parent, runRow(key)) : undefined;
};
