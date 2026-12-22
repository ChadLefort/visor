import type { Ticket } from '@visor/shared/chats/ticket';

import type { ConversationActions } from '../backend/actions';
import type { DockList } from '../dock/dock-list';
import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { boxFilled } from '../screen/drafts';
import { useChatStore } from '../screen/store';
import type { ChatStore } from '../screen/store';
import { parentChat } from '../side-chat/parent-chat';
import type { openedAgent } from './conversation-view';
import { pressKey } from './editor';
import type { Editor } from './editor';
import { useRun } from './useRun';

type Opened = ReturnType<typeof openedAgent>;

type ConversationKeysOptions = {
  ticket: Ticket;
  opened: Opened;
  asking: boolean;
  actions: ConversationActions;
  lists: readonly DockList[];
  editor?: Editor;
  stop?: () => void;
};

const nextAgent = (store: ChatStore, { agent, beside }: Opened, by: number) => {
  const count = beside.length;
  const next = agent && beside[(beside.indexOf(agent) + by + count) % count];

  if (next) store.getState().openAgent(next.id);
};

const backToChat = (store: ChatStore) => {
  const parent = parentChat(store.getState());

  parent?.open();

  return parent !== undefined;
};

export const useConversationKeys = (options: ConversationKeysOptions) => {
  const { ticket, opened, asking, actions, lists, editor, stop } = options;
  const store = useChatStore();
  const run = useRun();
  const { agent } = opened;
  const draftKey = agent ? `${ticket.key}/${agent.id}` : ticket.key;

  const interrupt = () => {
    const state = store.getState();
    const { diff, pane, clearDraft, openDiff, closeAgent, editing, edit } = state;
    const typed = pane === 'composer' && !asking && boxFilled(state, draftKey);

    if (editing) edit();
    else if (diff) openDiff(undefined);
    else if (typed && (agent || !stop)) clearDraft(draftKey);
    else if (agent) closeAgent();
    else if (stop) stop();
    else return false;

    return true;
  };

  const start = () => {
    if (agent || store.getState().editing) return true;

    if (ticket.status === 'approval') run(() => actions.approve(ticket.stage));
    else lists.find(({ button }) => button)?.button?.run();

    return true;
  };

  usePaneKeys('conversation', (event) => {
    const key = keyName(event);
    const { pane, diff, closeAgent, write } = store.getState();

    if (key === 'ctrl+c') return interrupt();

    if (key === 'ctrl+y') return start();

    if (key === 'ctrl+b') return backToChat(store);

    if (pane === 'composer' && pressKey(editor?.keys ?? [], key)) return true;

    if (!agent || diff || pane !== 'transcript') return false;

    if (key === 'q' || key === 'escape') closeAgent();
    else if (key === 'H' || key === 'L') nextAgent(store, opened, key === 'L' ? 1 : -1);
    else if (agent.council && (key === 'i' || key === 'ctrl+j')) {
      closeAgent();
      write();
    } else return false;

    return true;
  });
};
