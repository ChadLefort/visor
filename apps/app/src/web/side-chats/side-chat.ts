import type { QueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { createStore, useStore } from 'zustand';

import type { NewChat } from '@/web/chats/hooks';
import { conversations } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';

/** Where Send now can go besides a conversation: a chat it starts, which opens beside the page. */
export const NEW_SIDE_CHAT = 'new-side-chat';

const sideChat = createStore<{ key?: string }>()(() => ({}));

export const openSideChat = (key: string) => sideChat.setState({ key });

export const closeSideChat = () => sideChat.setState({ key: undefined });

export const useSideChat = () => useStore(sideChat, (state) => state.key);

/**
 * Starts a chat about what the owner is looking at, with that as its background, and opens it in
 * the drawer. Closed, it's a chat like any other.
 */
export const startSideChat = async (client: QueryClient, input: NewChat) => {
  const chat = await call(conversations.chats.$post({ json: input }));

  void refreshDashboard(client);
  openSideChat(chat.key);

  return chat;
};
