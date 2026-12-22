import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { useConversationPart } from '../backend/live';
import { runRow } from '../runs/run-row';
import { useChatStore } from './store';

const hasLists = ({ agents = [], split, council }: ConversationSnapshot) =>
  agents.length > 0 ||
  Boolean(split?.proposal ?? split?.runs.length) ||
  Boolean(council?.proposal ?? council?.runs.length);

const parentOf = ({ ticket: { runOf } }: ConversationSnapshot) =>
  runOf?.instance ? undefined : runOf?.key;

export const useLists = (key?: string) => {
  const store = useChatStore();
  const shown = useConversationPart(key, hasLists);
  const parent = useConversationPart(key, parentOf);

  if (shown) return () => store.getState().openDock();

  return parent && key ? () => store.getState().openChat(parent, runRow(key)) : undefined;
};
