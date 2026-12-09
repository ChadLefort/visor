import type { Ticket } from '@visor/shared/chats/ticket';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';

import { DeleteLocalTask } from '~/web/local-tasks/DeleteLocalTask';
import { SnoozeDialog } from '~/web/notifications/SnoozeDialog';
import { RemoveTicket } from '~/web/runs/RemoveTicket';

import type { useConversationRowActions } from './useConversationRowActions';

export const ConversationRowDialogs = ({
  ticket,
  actions,
}: {
  ticket: Ticket;
  actions: ReturnType<typeof useConversationRowActions>;
}) => {
  const { snooze, snoozing, setSnoozing, task, removing, setRemoving, onRemoved } = actions;

  return (
    <>
      {snooze.error && <ErrorNotice>{errorText(snooze.error)}</ErrorNotice>}
      <SnoozeDialog conversationKeys={[ticket.key]} isOpen={snoozing} onOpenChange={setSnoozing} />
      {task ? (
        removing && (
          <DeleteLocalTask
            task={task}
            hideTrigger
            isOpen
            onOpenChange={setRemoving}
            onDeleted={onRemoved}
          />
        )
      ) : (
        <RemoveTicket
          ticket={ticket}
          isOpen={removing}
          onOpenChange={setRemoving}
          onRemoved={onRemoved}
        />
      )}
    </>
  );
};
