import type { Ticket, TicketStatus } from '@visor/shared/chats/ticket';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { useWorkingPet } from '@visor/ui/pets/useWorkingPet';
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
