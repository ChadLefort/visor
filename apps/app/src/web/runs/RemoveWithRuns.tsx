import { useQueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/types';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { useState } from 'react';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField } from 'react-aria-components';

import { snapshotKey } from '~/web/data/query-keys';

import { removeTitle } from './remove-name';
import { runsChoice, useRemovableRuns, useRemoveWithRuns } from './remove-runs';
import type { RunName } from './remove-runs';
import { RemoveText } from './RemoveText';
import '~/web/settings/assets/checkbox.css';

type RunsChoiceProps = {
  runs: readonly RunName[];
  selected: boolean;
  onChange: (selected: boolean) => void;
};

const RunsChoice: FC<RunsChoiceProps> = ({ runs, selected, onChange }) => {
  const choice = runsChoice(runs);

  return (
    <>
      <CheckboxField isSelected={selected} onChange={onChange}>
        <CheckboxButton className="settings-checkbox">
          <span className="settings-check-indicator" aria-hidden="true">
            ✓
          </span>
          {choice.label}
        </CheckboxButton>
      </CheckboxField>
      <p>{choice.description}</p>
      {!selected && <p>Left off, its runs stay as conversations of their own.</p>}
    </>
  );
};

type RemoveWithRunsProps = {
  ticket: Ticket;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved?: (key: string) => void;
};

export const RemoveWithRuns: FC<RemoveWithRunsProps> = ({
  ticket,
  isOpen,
  onOpenChange,
  onRemoved,
}) => {
  const client = useQueryClient();
  const remove = useRemoveWithRuns(ticket.key);
  const removable = useRemovableRuns(ticket.key);
  const runs = removable.data?.names ?? [];
  const [chosen, setChosen] = useState<boolean>();
  const removeRuns = chosen ?? runsChoice(runs).ticked;

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Remove ${removeTitle(ticket)}?`}
      confirmLabel="Remove"
      pendingLabel="Removing..."
      pending={remove.isPending}
      error={remove.error ?? removable.error}
      confirmDisabled={!removable.data}
      onConfirm={() =>
        remove.mutate(
          { runs: removeRuns, seen: removable.data?.keys ?? [] },
          {
            onSuccess: () => {
              client.removeQueries({ queryKey: snapshotKey(ticket.key) });
              onOpenChange(false);
              onRemoved?.(ticket.key);
            },
          },
        )
      }
    >
      <RemoveText ticket={ticket} />
      {runs.length > 0 && <RunsChoice runs={runs} selected={removeRuns} onChange={setChosen} />}
    </ConfirmDialog>
  );
};
