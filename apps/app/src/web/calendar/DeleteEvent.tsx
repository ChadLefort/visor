import type { CalendarEvent } from '@visor/shared/calendar/calendar';
import { IconButton } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { useCalendarAction } from './hooks';

type DeleteEventProps = { event: CalendarEvent; onDeleted: () => void };

export const DeleteEvent: FC<DeleteEventProps> = ({ event, onDeleted }) => {
  const [open, setOpen] = useState(false);
  const actions = useCalendarAction();

  return (
    <>
      <IconButton label="Delete event" onPress={() => setOpen(true)}>
        <Trash2 size={17} />
      </IconButton>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title="Delete this event?"
        confirmLabel="Delete event"
        pendingLabel="Deleting…"
        pending={actions.isPending}
        error={actions.error}
        onConfirm={() => {
          actions.submit({ action: 'delete', id: event.id, revision: event.revision }, onDeleted);
        }}
      >
        <p>
          The event will be removed. Linked conversations, todos and agent schedules are kept. Pause
          or cancel linked schedules separately.
        </p>
      </ConfirmDialog>
    </>
  );
};
