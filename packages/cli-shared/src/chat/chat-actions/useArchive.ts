import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { Command } from '@visor/cli-shared/navigation/moves';
import { icons } from '@visor/cli-shared/theme/icons';

import { setArchived } from '../backend/actions';
import { leaderKeysTo } from '../keys/leader';
import { useChatStore } from '../screen/store';
import { useChatTicket } from './useChatTicket';

export const useArchive = (key?: string) => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();
  const { toast } = useToast();
  const archived = Boolean(useChatTicket(key)?.archivedAt);

  const toggle = () => {
    if (!key) return;

    store.getState().open();

    run(async () => {
      await setArchived(chats, { key, archived: !archived });

      if (archived) return toast('Back with your other chats.');

      store.getState().chatsGone([key]);
      toast(`Archived. ${leaderKeysTo('archived')}, lists your archived chats.`, 'info');
    });
  };

  return {
    id: 'archive',
    key: 'a',
    label: archived ? 'Unarchive' : 'Archive',
    icon: icons.archive,
    color: 'muted',
    run: toggle,
  } satisfies Command;
};
