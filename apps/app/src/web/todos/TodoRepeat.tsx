import { timeOfDay } from '@visor/shared/todos/todo-dates';
import { draftRepeat, TODO_REPEATS } from '@visor/shared/todos/todo-draft';
import { todoRepeatKind } from '@visor/shared/todos/todo-list';
import type { TodoInput } from '@visor/shared/todos/todo-list';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { Label, RadioGroup, Text } from 'react-aria-components';

import { DayPicker } from '~/web/shared/DayPicker';

type TodoRepeatProps = {
  value: TodoInput['repeat'];
  due: string;
  timeZone: string;
  onChange: (repeat: TodoInput['repeat']) => void;
  isDisabled: boolean;
};

export const TodoRepeat: FC<TodoRepeatProps> = ({ value, due, timeZone, onChange, isDisabled }) => {
  const kind = todoRepeatKind(value);

  return (
    <div className="todo-recurrence">
      <RadioGroup
        className="field"
        value={kind}
        onChange={(next) => {
          const offered = TODO_REPEATS.find((id) => id === next);

          if (offered) onChange(draftRepeat(offered, { due, repeat: value }));
        }}
        isDisabled={isDisabled}
      >
        <Label>Repeat</Label>
        <div className="segmented">
          {TODO_REPEATS.map((id) => (
            <Segment key={id} value={id} isDisabled={id !== 'never' && !due}>
              {id[0]?.toUpperCase() + id.slice(1)}
            </Segment>
          ))}
          {kind === 'custom' && <Segment value="custom">Custom</Segment>}
        </div>
        <Text slot="description">
          Completing an occurrence keeps it under Completed and adds the next one.
        </Text>
      </RadioGroup>
      {kind === 'weekly' && value?.kind === 'weekly' && (
        <DayPicker
          days={value.days}
          onChange={(days) => onChange({ ...value, days })}
          isRequired
          isDisabled={isDisabled}
        />
      )}
      {value?.kind === 'monthly' && (
        <p className="todo-scope">On day {value.day}, or the last day of shorter months.</p>
      )}
      {value && value.kind !== 'interval' && value.kind !== 'once' && (
        <p className="todo-scope">
          At {value.times.map(timeOfDay).join(', ')} in {timeZone.replaceAll('_', ' ')}.
        </p>
      )}
    </div>
  );
};
