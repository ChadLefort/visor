import { getDayOfWeek, parseDateTime } from '@internationalized/date';
import { EVERY_DAY } from '@visor/shared/cron-schedule';
import type { TodoInput } from '@visor/shared/todo-list';
import type { FC } from 'react';
import { Label, Radio, RadioGroup, Text } from 'react-aria-components';

import { DayPicker } from '@/web/shared/DayPicker';
import { tryParse } from '@/web/shared/try-parse';

import { timeOfDay } from './todo-dates';

type TodoRepeatProps = {
  value: TodoInput['repeat'];
  due: string;
  timeZone: string;
  onChange: (repeat: TodoInput['repeat']) => void;
  isDisabled: boolean;
};

const recurrenceKind = (value: TodoRepeatProps['value']) =>
  !value
    ? 'none'
    : value.kind === 'weekly'
      ? value.days.length === 7
        ? 'daily'
        : 'weekly'
      : value.kind === 'monthly'
        ? 'monthly'
        : 'custom';

const changeRecurrence = (next: string, due: string, onChange: TodoRepeatProps['onChange']) => {
  if (next === 'none') return onChange(undefined);

  const date = tryParse(() => parseDateTime(due));
  const time = due.slice(11, 16);

  // An incomplete date keeps the existing repeat until the date can be used.
  if (!date) return;

  if (next === 'monthly') onChange({ kind: 'monthly', day: date.day, times: [time] });
  else
    onChange({
      kind: 'weekly',
      days: next === 'daily' ? EVERY_DAY : [getDayOfWeek(date, 'en-US')],
      times: [time],
    });
};

export const TodoRepeat: FC<TodoRepeatProps> = ({ value, due, timeZone, onChange, isDisabled }) => {
  const kind = recurrenceKind(value);

  return (
    <div className="todo-recurrence">
      <RadioGroup
        className="field"
        value={kind}
        onChange={(next) => changeRecurrence(next, due, onChange)}
        isDisabled={isDisabled}
      >
        <Label>Repeat</Label>
        <div className="segmented">
          {['none', 'daily', 'weekly', 'monthly'].map((id) => (
            <Radio key={id} className="segment" value={id} isDisabled={id !== 'none' && !due}>
              {id === 'none' ? 'Never' : id[0]?.toUpperCase() + id.slice(1)}
            </Radio>
          ))}
          {kind === 'custom' && (
            <Radio className="segment" value="custom">
              Custom
            </Radio>
          )}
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
