import type { Ticket } from '@visor/shared/chats/ticket';
import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';

export type RemoveTicketProps = {
  ticket: Ticket;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved?: (key: string) => void;
};

const RemoveDialog = lazy(() =>
  import('./RemoveDialog').then((module) => ({ default: module.RemoveDialog })),
);

export const RemoveTicket: FC<RemoveTicketProps> = (props) => {
  const [opened, setOpened] = useState(props.isOpen);

  if (props.isOpen && !opened) setOpened(true);

  if (!opened) return null;

  return (
    <Suspense fallback={null}>
      <RemoveDialog {...props} />
    </Suspense>
  );
};
