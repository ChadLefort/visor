import { useToast } from '@visor/cli-shared/components/Toast';
import type { Run } from '@visor/shared/workflow/orchestration';

import { useChat } from '../screen/store';

export const useOpenRun = () => {
  const { toast } = useToast();
  const openChat = useChat((state) => state.openChat);

  return ({ key, instance }: Pick<Run, 'key' | 'instance'>) => {
    if (instance) toast(`It's on ${instance.name}. Open it there.`, 'info');
    else openChat(key);
  };
};
