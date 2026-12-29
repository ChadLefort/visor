import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';

import { bringBack } from '../backend/actions';
import { useVms } from '../facts/vms';
import { useChatToast } from './useChatToast';

export const useBringBack = (ticket: Ticket) => {
  const { chats } = useApp();
  const { toast } = useChatToast(ticket);
  const run = useRun();
  const vm = useVms()?.find(({ folder, clone }) => clone && folder === ticket.vm);

  if (!vm || !isChat(ticket)) return undefined;

  return () => {
    toast('Bringing commits back...', 'info');

    run(async () => {
      const { message, detail } = await bringBack(chats, vm.folder);

      toast(detail ? `${message}. ${detail}` : message);
    });
  };
};
