import { machineOf } from '@visor/shared/link/vm-address';
import { keyPage } from '@visor/shared/navigation/web-shell';
import type { Run } from '@visor/shared/workflow/orchestration';

import { useChat } from '../screen/store';
import { useOpenThere } from './useOpenThere';

export const useOpenRun = () => {
  const openThere = useOpenThere();
  const openChat = useChat((state) => state.openChat);

  return ({ key, instance }: Pick<Run, 'key' | 'instance'>, row?: string) => {
    const url = instance && machineOf(instance.url);
    const there = instance?.key ?? key;

    if (instance && url) {
      void openThere({ url, name: instance.name }, instance.path ?? keyPage(there));
    } else {
      openChat(there, row);
    }
  };
};
