import type { Ticket } from '@visor/shared/types';
import { type FC, type RefObject, useEffect, useRef } from 'react';

import { RenameChat } from '@/web/chats/RenameChat';
import { DeleteLocalTask } from '@/web/local-tasks/DeleteLocalTask';
import { PiForkButton } from '@/web/pi-handoff/PiForkButton';

import { RemoveTicket } from '../RemoveTicket';
import type { ToolbarState } from './toolbar-state';

type ToolbarDialogsProps = {
  ticket: Ticket;
  onLocalTaskDeleted?: (id: string) => void;
  toolbar: ToolbarState;
  codeVisible: boolean;
  overflowRef: RefObject<HTMLDivElement | null>;
};

const useFocusOverflowOnClose = (
  dialogOpen: boolean,
  overflowRef: RefObject<HTMLDivElement | null>,
) => {
  const previousDialogOpen = useRef(false);

  useEffect(() => {
    // The outgoing menu is gone when a confirmation restores focus.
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
  codeVisible,
  overflowRef,
}) => {
  const dialogOpen =
    toolbar.forkOpen ||
    toolbar.deleteOpen ||
    toolbar.removeOpen ||
    toolbar.renameOpen ||
    (toolbar.diffOpen && !codeVisible);

  useFocusOverflowOnClose(dialogOpen, overflowRef);

  return (
    <>
      {toolbar.coding && (
        <PiForkButton
          ticketKey={ticket.key}
          label={toolbar.forkLabel}
          hideTrigger
          isOpen={toolbar.forkOpen}
          onOpenChange={toolbar.setForkOpen}
        />
      )}
      {toolbar.localTask && toolbar.deleteOpen && (
        <DeleteLocalTask
          task={toolbar.localTask}
          hideTrigger
          isOpen
          onOpenChange={toolbar.setDeleteOpen}
          onDeleted={onLocalTaskDeleted}
        />
      )}
      {toolbar.chat && (
        <RenameChat
          chat={ticket}
          anchorRef={toolbar.titleRef}
          isOpen={toolbar.renameOpen}
          onOpenChange={toolbar.setRenameOpen}
        />
      )}
      <RemoveTicket
        ticket={ticket}
        isOpen={toolbar.removeOpen}
        onOpenChange={toolbar.setRemoveOpen}
        onRemoved={onLocalTaskDeleted}
      />
    </>
  );
};
