import { isChat } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import type { FC } from 'react';

import { useDashboard } from '~/web/data/dashboard';
import { BringBack } from '~/web/vms/BringBack';
import { useKnownVms } from '~/web/vms/hooks';

export const ChatVmBar: FC<{ ticketKey: string }> = ({ ticketKey }) => {
  const chat = conversationsOf(useDashboard().data).find(({ key }) => key === ticketKey);
  const vm = useKnownVms()?.find(({ folder, clone }) => clone && folder === chat?.vm);

  if (!vm || !chat || !isChat(chat)) return null;

  return (
    <div className="git-vm-bar">
      <span>{VM_WORDS.commitsStay}</span>
      <BringBack folder={vm.folder} />
    </div>
  );
};
