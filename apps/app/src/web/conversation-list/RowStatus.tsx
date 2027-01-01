import type { Ticket, TicketStatus } from '@visor/shared/chats/ticket';
import { runsInLabel } from '@visor/shared/vms/runs-in';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { MessageSquare, Server } from 'lucide-react';
import type { FC } from 'react';

type RowStatusProps = {
  item: Pick<Ticket, 'key' | 'provider'>;
  status?: TicketStatus;
  label?: string;
};

export const RowStatus: FC<RowStatusProps> = ({ item: { key, provider }, status, label }) =>
  status ? (
    <StatusIcon status={status} label={label} pet={{ key, provider }} />
  ) : (
    <MessageSquare size={15} aria-hidden="true" />
  );

export const RowVm: FC<{ vm: Ticket['vm'] }> = ({ vm }) =>
  vm && (
    <Server className="row-vm" size={14} role="img">
      <title>{`Runs in ${runsInLabel(vm)}`}</title>
    </Server>
  );
