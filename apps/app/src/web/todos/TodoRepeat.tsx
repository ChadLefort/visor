import { getDayOfWeek, parseDateTime } from '@internationalized/date';
import { todoRepeatKind, todoRepeatSchedule } from '@visor/shared/todos/todo-list';
import type { TodoInput } from '@visor/shared/todos/todo-list';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { Label, RadioGroup, Text } from 'react-aria-components';

import { DayPicker } from '~/web/shared/DayPicker';
import { tryParse } from '~/web/shared/try-parse';

import { timeOfDay } from './todo-dates';

type TodoRepeatProps = {
  value: TodoInput['repeat'];
  due: string;
  timeZone: string;
  onChange: (repeat: TodoInput['repeat']) => void;
  isDisabled: boolean;
};

const OFFERED = ['never', 'daily', 'weekly', 'monthly'] as const;

const changeRecurrence = (
  next: string,
  { value, due, onChange }: Pick<TodoRepeatProps, 'value' | 'due' | 'onChange'>,
) => {
  const kind = OFFERED.find((id) => id === next);

  if (!kind) return;

  if (kind === 'never') return onChange(undefined);

  const date = tryParse(() => parseDateTime(due));

  // An incomplete date keeps the existing repeat until the date can be used.
  if (!date) return;

  onChange(
    todoRepeatSchedule(
      kind,
      { weekday: getDayOfWeek(date, 'en-US'), day: date.day, time: due.slice(11, 16) },
      value,
    ),
  );
};

export const TodoRepeat: FC<TodoRepeatProps> = ({ value, due, timeZone, onChange, isDisabled }) => {
  const kind = todoRepeatKind(value);

  return (
    <div className="todo-recurrence">
      <RadioGroup
        className="field"
        value={kind}
        onChange={(next) => changeRecurrence(next, { value, due, onChange })}
        isDisabled={isDisabled}
      >
        <Label>Repeat</Label>
        <div className="segmented">
          {OFFERED.map((id) => (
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
