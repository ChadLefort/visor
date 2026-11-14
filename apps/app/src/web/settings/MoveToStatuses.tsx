import type { JiraBoard } from '@visor/shared/jira-panel';
import { Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Check } from 'lucide-react';
import { type FC, useId, useState } from 'react';
import { Label, TextField, ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import {
  addStatuses,
  boardStatusNames,
  pickedStatuses,
  type StatusChip,
  statusChips,
} from './move-to-statuses';
import { useFieldError, type WorkflowForm } from './workflow-form';

type MoveToStatusesProps = { form: WorkflowForm; board: JiraBoard; disabled: boolean };

const ChipText: FC<{ chip: StatusChip; marked: boolean; isSelected: boolean }> = ({
  chip,
  marked,
  isSelected,
}) => (
  <>
    {isSelected && <Check size={14} aria-hidden="true" />}
    {chip.name}
    {marked && !chip.onBoard && <span className="move-to-missing">not on the board</span>}
  </>
);

type AddStatusProps = { disabled: boolean; onAdd: (typed: string) => void };

// Enter or a comma turns what's typed into a chip; what follows the last comma stays to finish.
const AddStatus: FC<AddStatusProps> = ({ disabled, onAdd }) => {
  const [typed, setTyped] = useState('');

  return (
    <TextField
      className="field move-to-add"
      value={typed}
      isDisabled={disabled}
      onChange={(text) => {
        const comma = text.lastIndexOf(',');

        if (comma >= 0) onAdd(text.slice(0, comma));

        setTyped(comma >= 0 ? text.slice(comma + 1).trimStart() : text);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;

        // Enter would otherwise save the workflow form it's in.
        event.preventDefault();
        onAdd(typed);
        setTyped('');
      }}
    >
      <Label>Add status</Label>
      <Input placeholder="Type a status, then Enter" />
    </TextField>
  );
};

/**
 * The statuses agents may move a ticket to, as chips: the board's to pick from, and any saved or
 * typed by name that the board doesn't have, marked as such. None picked allows any status.
 */
export const MoveToStatuses: FC<MoveToStatusesProps> = ({ form, board, disabled }) => {
  const error = useFieldError(form, 'moveTo');
  const statuses = boardStatusNames(board);
  const headingId = useId();
  const hintId = useId();

  return (
    <div
      className="field move-to"
      role="group"
      aria-labelledby={headingId}
      aria-describedby={hintId}
    >
      <span className="field-label" id={headingId} data-setting-label>
        Statuses tickets can move to
      </span>
      <p className="field-description" id={hintId}>
        {statuses.length
          ? 'Pick the statuses agents may move a ticket to, or add one by name.'
          : 'Add the statuses agents may move a ticket to by name, like In Review.'}{' '}
        With none, any status is allowed. Agents only ever move a ticket, never comment on it or
        change anything else.
      </p>
      <form.Field name="moveTo">
        {(field) => {
          const chips = statusChips(statuses, field.state.value);

          return (
            <>
              {chips.length > 0 && (
                <ToggleButtonGroup
                  className="filter-chips"
                  aria-labelledby={headingId}
                  selectionMode="multiple"
                  selectedKeys={field.state.value}
                  isDisabled={disabled}
                  onSelectionChange={(keys) =>
                    field.handleChange(pickedStatuses(chips, (name) => keys.has(name)))
                  }
                >
                  {chips.map((chip) => (
                    <ToggleButton
                      key={chip.name}
                      id={chip.name}
                      className="filter-chip move-to-chip"
                      data-off-board={(statuses.length > 0 && !chip.onBoard) || undefined}
                    >
                      {({ isSelected }) => (
                        <ChipText
                          chip={chip}
                          marked={statuses.length > 0}
                          isSelected={isSelected}
                        />
                      )}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              )}
              <AddStatus
                disabled={disabled}
                onAdd={(typed) =>
                  field.handleChange(addStatuses(statuses, field.state.value, typed))
                }
              />
            </>
          );
        }}
      </form.Field>
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </div>
  );
};
