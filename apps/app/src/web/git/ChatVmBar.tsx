import { conversationsOf } from '@visor/shared/home/dashboard';
import type { FC } from 'react';

import { useDashboard } from '~/web/data/dashboard';
import { BringBack } from '~/web/vms/BringBack';
import { useKnownVms } from '~/web/vms/hooks';

export const ChatVmBar: FC<{ ticketKey: string }> = ({ ticketKey }) => {
  const chat = conversationsOf(useDashboard().data).find(({ key }) => key === ticketKey);
  const vm = useKnownVms()?.find(({ folder, clone }) => clone && folder === chat?.vm);

  if (!vm) return null;

  return (
    <div className="git-vm-bar">
      <span>Commits stay in the VM</span>
      <BringBack folder={vm.folder} />
    </div>
  );
};
