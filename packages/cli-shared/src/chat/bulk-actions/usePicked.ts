import { pickedItems } from '@visor/shared/chats/bulk-actions';
import type { Picked } from '@visor/shared/chats/bulk-actions';

import { useDashboardPart } from '../backend/live';
import { useChat } from '../screen/store';

const NONE: Picked[] = [];

export const usePicked = () => {
  const picked = useChat((state) => state.picked);

  return useDashboardPart((dashboard) => pickedItems(dashboard, picked)) ?? NONE;
};
