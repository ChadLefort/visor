import type { Ticket } from '@visor/shared/chats/ticket';

import type { ConversationActions } from '../backend/actions';
import type { DockList } from '../dock/dock-list';
import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChatStore } from '../screen/store';
import type { openedAgent } from './conversation-view';
import { useRun } from './useRun';

type ConversationKeysOptions = {
  ticket: Ticket;
  opened: ReturnType<typeof openedAgent>;
  asking: boolean;
  actions: ConversationActions;
  lists: readonly DockList[];
  stop?: () => void;
};

export const useConversationKeys = ({
  ticket,
  opened: { agent, beside },
  asking,
  actions,
  lists,
  stop,
}: ConversationKeysOptions) => {
  const store = useChatStore();
  const run = useRun();
  const draftKey = agent ? `${ticket.key}/${agent.id}` : ticket.key;

  const nextAgent = (by: number) => {
    const count = beside.length;
    const next = agent && beside[(beside.indexOf(agent) + by + count) % count];

    if (next) store.getState().openAgent(next.id);
  };

  const interrupt = () => {
    const { diff, pane, drafts, images, clearDraft, openDiff, closeAgent, editing, edit } =
      store.getState();

    const written = drafts[draftKey] || images[draftKey]?.length;
    const typed = pane === 'composer' && !asking && written;

    if (diff) openDiff(undefined);
    else if (editing) edit();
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

    if (!agent || diff || pane !== 'transcript') return false;

    if (key === 'q' || key === 'escape') closeAgent();
    else if (key === 'H' || key === 'L') nextAgent(key === 'L' ? 1 : -1);
    else if (agent.council && (key === 'i' || key === 'ctrl+j')) {
      closeAgent();
      write();
    } else return false;

    return true;
  });
};
