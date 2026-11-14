import type { Ticket, TicketStatus } from '@visor/shared/types';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { useWorkingPet } from '@visor/ui/pets/useWorkingPet';
import { StatusIcon } from '@visor/ui/ui';
import type { FC } from 'react';

type RowMarksProps = {
  item: Ticket;
  /** The status the row shows, if any; a running one shows the item's working pet. */
  status?: TicketStatus;
  label?: string;
};

/** A chat or ticket row's provider and status, at the end of its first line. */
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
