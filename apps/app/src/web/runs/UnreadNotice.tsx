import { worksInVm } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { FC } from 'react';

import type { useLiveSnapshot } from '~/web/data/snapshots';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { isVmStopped } from '~/web/vms/vm-stopped';
import { ChatVmNotice } from '~/web/vms/VmNotice';

type UnreadNoticeProps = {
  chatKey: string;
  ticket: Ticket | undefined;
  snapshot: ReturnType<typeof useLiveSnapshot>;
};

export const UnreadNotice: FC<UnreadNoticeProps> = ({ chatKey, ticket, snapshot }) => {
  if (ticket?.starting) return null;

  if ((ticket && worksInVm(ticket)) || isVmStopped(snapshot.error)) {
    return snapshot.isSuccess ? null : (
      <ChatVmNotice chatKey={chatKey} vmState={ticket?.vmState} snapshot={snapshot} />
    );
  }

  if (!snapshot.error || snapshot.data) return null;

  return <QueryErrorNotice query={snapshot} />;
};
