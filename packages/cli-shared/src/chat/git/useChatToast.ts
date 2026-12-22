import { useToast } from '@visor/cli-shared/components/Toast';
import type { Ticket } from '@visor/shared/chats/ticket';

import { useChatStore } from '../screen/store';

export type ChatToast = ReturnType<typeof useChatToast>;

export const useChatToast = ({ key, summary }: Pick<Ticket, 'key' | 'summary'>) => {
  const store = useChatStore();
  const { toast } = useToast();
  const isOpen = () => store.getState().key === key;

  return {
    isOpen,
    toast: (message: string, type?: Parameters<typeof toast>[1]) =>
      toast(isOpen() ? message : `In "${summary}": ${message}`, type),
  };
};
