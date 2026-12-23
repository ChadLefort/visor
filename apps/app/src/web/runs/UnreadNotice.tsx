import { worksInVm } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';

import type { useLiveSnapshot } from '~/web/data/snapshots';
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

  return (
    <ErrorNotice
      retry={() => {
        void snapshot.refetch();
      }}
    >
      {errorText(snapshot.error)}
    </ErrorNotice>
  );
};
