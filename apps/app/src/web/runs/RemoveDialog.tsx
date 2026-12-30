import { useQueryClient } from '@tanstack/react-query';
import { removeTakesRuns } from '@visor/shared/chats/archive';
import type { RemovableRuns } from '@visor/shared/chats/chats';
import { removeNote, removeTitle } from '@visor/shared/chats/removal';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { Checkbox } from '@visor/ui/controls/Checkbox';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { useState } from 'react';
import type { FC } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { snapshotKey } from '~/web/data/query-keys';

import { useRemovableRuns, useRemoveWithRuns } from './remove-runs';
import type { RemoveTicketProps } from './RemoveTicket';

type RunsChoiceProps = {
  choice: NonNullable<RemovableRuns['choice']>;
  selected: boolean;
  onChange: (selected: boolean) => void;
};

const RunsChoice: FC<RunsChoiceProps> = ({ choice, selected, onChange }) => (
  <>
    <Checkbox isSelected={selected} onChange={onChange}>
      {choice.label}
    </Checkbox>
    <p>{choice.description}</p>
    {!selected && <p>{choice.off}</p>}
  </>
);

export const RemoveDialog: FC<RemoveTicketProps> = ({
  ticket,
  isOpen,
  onOpenChange,
  onRemoved,
}) => {
  const client = useQueryClient();

  const takesRuns = useDashboardPart((dashboard) =>
    removeTakesRuns(ticket, conversationsOf(dashboard)),
  ).data;

  const removable = useRemovableRuns(ticket.key, Boolean(takesRuns));
  const remove = useRemoveWithRuns(ticket.key);
  const [chosen, setChosen] = useState<boolean>();
  const choice = takesRuns ? removable.data?.choice : undefined;
  const runs = chosen ?? choice?.ticked ?? false;

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Remove ${removeTitle(ticket)}?`}
      confirmLabel="Remove"
      pendingLabel="Removing..."
      action={{
        isPending: remove.isPending,
        error: remove.error ?? removable.error,
        reset: remove.reset,
      }}
      confirmDisabled={takesRuns && !removable.data}
      onConfirm={() =>
        remove.mutate(takesRuns ? { runs, seen: removable.data?.keys ?? [] } : {}, {
          onSuccess: () => {
            client.removeQueries({ queryKey: snapshotKey(ticket.key) });
            onOpenChange(false);
            onRemoved?.(ticket.key);
          },
        })
      }
    >
      <p>{removeNote(ticket)}</p>
      {choice && <RunsChoice choice={choice} selected={runs} onChange={setChosen} />}
    </ConfirmDialog>
  );
};
