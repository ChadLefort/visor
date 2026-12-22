import type { Ticket, TicketStatus } from '@visor/shared/chats/ticket';
import { runsInLabel } from '@visor/shared/vms/runs-in';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { useWorkingPet } from '@visor/ui/pets/useWorkingPet';
import { Server } from 'lucide-react';
import type { FC } from 'react';

type RowMarksProps = {
  item: Ticket;
  status?: TicketStatus;
  label?: string;
};

export const RowMarks: FC<RowMarksProps> = ({ item, status, label }) => {
  const pet = useWorkingPet(item.status, item.provider, item.key);

  return (
    <span className="ticket-item-marks">
      {item.vm && (
        <Server className="ticket-item-vm" size={14} role="img">
          <title>{`Runs in ${runsInLabel(item.vm)}`}</title>
        </Server>
      )}
      {item.provider && !pet && <ProviderIcon provider={item.provider} size={14} />}
      {status && (
        <StatusIcon
          status={status}
          label={label}
          pet={{ key: item.key, provider: item.provider }}
        />
      )}
    </span>
  );
};
