import { pickedItems } from '@visor/shared/chats/bulk-actions';

import { useDashboardCache } from '../backend/live';
import { useChatStore } from '../screen/store';

export const useOpenActions = () => {
  const store = useChatStore();
  const { read } = useDashboardCache();

  return (target?: string) => {
    const { pane, picked, open } = store.getState();
    const items = pickedItems(read(), picked);

    const isPicked = target
      ? items.some(({ ticket }) => ticket.key === target)
      : pane === 'sidebar';

    if (isPicked && items.length > 1) open('bulk-actions');
    else open('chat-actions', target);
  };
};
