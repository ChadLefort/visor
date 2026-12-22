import { keyPage } from '@visor/shared/navigation/web-shell';
import type { Run } from '@visor/shared/workflow/orchestration';

import { useChat } from '../screen/store';
import { useOpenThere } from './useOpenThere';

export const useOpenRun = () => {
  const openThere = useOpenThere();
  const openChat = useChat((state) => state.openChat);

  return ({ key, instance }: Pick<Run, 'key' | 'instance'>, row?: string) => {
    if (instance) void openThere(instance, keyPage(key));
    else openChat(key, row);
  };
};
