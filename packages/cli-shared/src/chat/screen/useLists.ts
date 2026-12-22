import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { useConversationPart } from '../backend/live';
import { dockHolds } from '../conversation/dock-holds';
import { runRow } from '../runs/run-row';
import { useChat, useChatStore } from './store';

const parentOf = ({ ticket: { runOf } }: ConversationSnapshot) =>
  runOf?.instance ? undefined : runOf?.key;

export const useLists = (key = '') => {
  const store = useChatStore();
  const attached = useChat((state) => state.attached[key]);

  const shown = useConversationPart(key, (snapshot) =>
    Object.values(dockHolds(snapshot, attached)).some(Boolean),
  );

  const parent = useConversationPart(key, parentOf);

  if (shown) return () => store.getState().openDock();

  return parent && key ? () => store.getState().openChat(parent, runRow(key)) : undefined;
};
