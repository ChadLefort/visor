import { useToast } from '@visor/cli-shared/components/Toast';

import { useChatStore } from '../screen/store';

export const useOpenStarted = () => {
  const store = useChatStore();
  const { toast } = useToast();

  return (key: string, title: string) => {
    const { overlay, openChat } = store.getState();

    if (overlay === 'work') openChat(key);
    else toast(`Started ${title}.`, 'success');
  };
};
