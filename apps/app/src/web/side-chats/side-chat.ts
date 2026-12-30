import type { QueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { createStore, useStore } from 'zustand';

import type { NewChat } from '~/web/chats/hooks';
import { conversations } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

export const NEW_SIDE_CHAT = 'new-side-chat';

const sideChat = createStore<{ key?: string }>()(() => ({}));

export const openSideChat = (key: string) => sideChat.setState({ key });

export const closeSideChat = () => sideChat.setState({ key: undefined });

export const useSideChat = () => useStore(sideChat, (state) => state.key);

export const startChat = async (client: QueryClient, input: NewChat) => {
  const chat = await call(conversations.chats.$post({ json: input }));

  void refreshDashboard(client);

  return chat;
};

export const startSideChat = async (client: QueryClient, input: NewChat) => {
  const chat = await startChat(client, input);

  openSideChat(chat.key);

  return chat;
};
