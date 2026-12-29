import { placeRequest } from '@visor/shared/chats/chat-place';

import type { Where } from '../drafts/setup';
import { usePickedRunsIn } from '../facts/usePickedRunsIn';
import { useChat } from '../screen/store';

export const useRunsIn = (where: Where) => {
  const picked = useChat(({ setup }) => setup.vm);
  const changeSetup = useChat((state) => state.changeSetup);

  return {
    ...usePickedRunsIn(placeRequest(where.project, where.place), picked),
    pick: (next: string | null) => changeSetup((setup) => ({ ...setup, where, vm: next })),
  };
};
