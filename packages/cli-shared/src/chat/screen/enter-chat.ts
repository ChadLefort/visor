import { hasDraft } from './outgoing';
import { NEW_CHAT_DRAFT } from './store';
import type { ChatStore } from './store';

type Entering = { to: string; from?: string };

export const enterChat = (store: ChatStore, { to, from }: Entering) => {
  const state = store.getState();
  const { key, overlay, agent, editing, openChat } = state;
  const isWriting = hasDraft(state, from ?? NEW_CHAT_DRAFT);

  if (key !== from || overlay || agent || editing || isWriting) return false;

  openChat(to);

  return true;
};

export const startedNotice = (what: 'chat' | 'side chat') =>
  `Your ${what} started. Press Ctrl-P to find it in your chats.`;
