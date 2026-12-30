import type { Ticket } from '@visor/shared/chats/ticket';
import { useEffect, useRef } from 'react';
import type { FC, RefObject } from 'react';

import { RenameChat } from '~/web/chats/RenameChat';
import { DeleteLocalTask } from '~/web/local-tasks/DeleteLocalTask';
import { PiForkDialog } from '~/web/pi-handoff/PiForkDialog';

import { RemoveTicket } from '../RemoveTicket';
import type { ToolbarState } from './toolbar-state';

type ToolbarDialogsProps = {
  ticket: Ticket;
  onLocalTaskDeleted?: (id: string) => void;
  toolbar: ToolbarState;
  overflowRef: RefObject<HTMLDivElement | null>;
};

const useFocusOverflowOnClose = (
  dialogOpen: boolean,
  overflowRef: RefObject<HTMLDivElement | null>,
) => {
  const previousDialogOpen = useRef(false);

  useEffect(() => {
    if (previousDialogOpen.current && !dialogOpen) {
      overflowRef.current
        ?.querySelector<HTMLButtonElement>('button')
        ?.focus({ preventScroll: true });
    }

    previousDialogOpen.current = dialogOpen;
  }, [dialogOpen, overflowRef]);
};

export const ToolbarDialogs: FC<ToolbarDialogsProps> = ({
  ticket,
  onLocalTaskDeleted,
  toolbar,
  overflowRef,
}) => {
  const { dialog } = toolbar;

  const onOpenChange = (open: boolean) => {
    if (!open) toolbar.closeDialog();
  };

  useFocusOverflowOnClose(dialog !== undefined, overflowRef);

  return (
    <>
      {toolbar.canFork && (
        <PiForkDialog
          key={ticket.key}
          ticketKey={ticket.key}
          label={toolbar.forkLabel}
          isOpen={dialog === 'fork'}
          onOpenChange={onOpenChange}
        />
      )}
      {toolbar.localTask && dialog === 'delete' && (
        <DeleteLocalTask
          task={toolbar.localTask}
          onOpenChange={onOpenChange}
          onDeleted={onLocalTaskDeleted}
        />
      )}
      {toolbar.chat && (
        <RenameChat
          chat={ticket}
          anchorRef={toolbar.titleRef}
          isOpen={dialog === 'rename'}
          onOpenChange={onOpenChange}
        />
      )}
      <RemoveTicket
        ticket={ticket}
        isOpen={dialog === 'remove'}
        onOpenChange={onOpenChange}
        onRemoved={onLocalTaskDeleted}
      />
    </>
  );
};
