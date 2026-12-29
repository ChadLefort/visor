import type { RemovableRuns } from '@visor/shared/chats/chats';
import { useState } from 'react';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField } from 'react-aria-components';

import { useRemovableRuns, useRemoveWithRuns } from './remove-runs';
import { RemoveConfirm } from './RemoveConfirm';
import type { RemoveTicketProps } from './RemoveConfirm';
import '@visor/ui/controls/assets/checkbox.css';

type RunsChoiceProps = {
  choice: NonNullable<RemovableRuns['choice']>;
  selected: boolean;
  onChange: (selected: boolean) => void;
};

const RunsChoice: FC<RunsChoiceProps> = ({ choice, selected, onChange }) => (
  <>
    <CheckboxField isSelected={selected} onChange={onChange}>
      <CheckboxButton className="checkbox">
        <span className="checkbox-indicator" aria-hidden="true">
          ✓
        </span>
        {choice.label}
      </CheckboxButton>
    </CheckboxField>
    <p>{choice.description}</p>
    {!selected && <p>{choice.off}</p>}
  </>
);

export const RemoveWithRuns: FC<RemoveTicketProps> = (props) => {
  const remove = useRemoveWithRuns(props.ticket.key);
  const removable = useRemovableRuns(props.ticket.key);
  const choice = removable.data?.choice;
  const [chosen, setChosen] = useState<boolean>();
  const removeRuns = chosen ?? choice?.ticked ?? false;

  return (
    <RemoveConfirm
      {...props}
      action={{
        isPending: remove.isPending,
        error: remove.error ?? removable.error,
        reset: remove.reset,
      }}
      confirmDisabled={!removable.data}
      remove={(removed) =>
        remove.mutate(
          { runs: removeRuns, seen: removable.data?.keys ?? [] },
          { onSuccess: removed },
        )
      }
    >
      {choice && <RunsChoice choice={choice} selected={removeRuns} onChange={setChosen} />}
    </RemoveConfirm>
  );
};
