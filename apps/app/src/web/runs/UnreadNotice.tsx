import { worksInVm } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';

import type { useLiveSnapshot } from '~/web/data/snapshots';
import { ChatVmNotice } from '~/web/vms/VmNotice';

type UnreadNoticeProps = {
  ticket: Ticket | undefined;
  snapshot: ReturnType<typeof useLiveSnapshot>;
};

export const UnreadNotice: FC<UnreadNoticeProps> = ({ ticket, snapshot }) => {
  if (ticket?.vm && worksInVm(ticket)) {
    return snapshot.isSuccess ? null : <ChatVmNotice vm={ticket.vm} snapshot={snapshot} />;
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
