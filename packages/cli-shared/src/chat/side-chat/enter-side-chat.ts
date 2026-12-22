import { hasDraft } from '../screen/outgoing';
import type { ChatStore } from '../screen/store';

export const enterSideChat = (store: ChatStore, side: string, parent: string) => {
  const state = store.getState();
  const { key, overlay, agent, editing, openChat } = state;

  if (key !== parent || overlay || agent || editing || hasDraft(state, parent)) return false;

  openChat(side);

  return true;
};
