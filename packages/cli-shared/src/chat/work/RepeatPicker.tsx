import { useToast } from '@visor/cli-shared/components/Toast';
import { WEEK_DAYS } from '@visor/shared/crons/crons';
import { draftRepeat, TODO_REPEATS, todoDraft } from '@visor/shared/todos/todo-draft';
import { todoRepeatKind } from '@visor/shared/todos/todo-list';
import type { Todo, TodoInput } from '@visor/shared/todos/todo-list';
import { useState } from 'react';

import { Picker } from '../palette/Picker';

type Repeat = TodoInput['repeat'];

type Weekly = Extract<Repeat, { kind: 'weekly' }>;

type DaysProps = {
  about: string;
  repeat: Weekly;
  onChange: (repeat: Weekly) => void;
  onLeave: () => void;
};

const DaysPicker = ({ about, repeat, onChange, onLeave }: DaysProps) => {
  const { toast } = useToast();
  const [days, setDays] = useState(repeat.days);

  const toggle = (day: number) => {
    const next = days.includes(day) ? days.filter((other) => other !== day) : [...days, day];

    if (!next.length) {
      toast('Choose at least one day.', 'info');

      return;
    }

    const sorted = next.toSorted((a, b) => a - b);

    setDays(sorted);
    onChange({ ...repeat, days: sorted });
  };

  return (
    <Picker
      title="Repeats on"
      about={about}
      searchable={false}
      empty=""
      onLeave={onLeave}
      items={WEEK_DAYS.map(({ day, name }) => ({
        id: name,
        label: name,
        current: days.includes(day),
        run: () => toggle(day),
      }))}
    />
  );
};

type RepeatPickerProps = {
  todo: Todo;
  onChange: (repeat: Repeat) => void;
  onLeave: () => void;
};

export const RepeatPicker = ({ todo, onChange, onLeave }: RepeatPickerProps) => {
  const [weekly, setWeekly] = useState<Weekly>();
  const used = todoRepeatKind(todo.repeat);

  if (weekly) {
    return <DaysPicker about={todo.title} repeat={weekly} onChange={onChange} onLeave={onLeave} />;
  }

  const pick = (kind: (typeof TODO_REPEATS)[number]) => {
    const repeat = draftRepeat(kind, todoDraft(todo));

    if (kind !== used) onChange(repeat);

    if (kind === 'weekly' && repeat?.kind === 'weekly') setWeekly(repeat);
    else onLeave();
  };

  return (
    <Picker
      title="Repeat"
      about={todo.title}
      note="Completing an occurrence keeps it under Completed and adds the next one."
      searchable={false}
      initial={used}
      empty=""
      onLeave={onLeave}
      items={TODO_REPEATS.map((kind) => ({
        id: kind,
        label: `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`,
        detail: kind === 'weekly' ? 'choose the days' : undefined,
        current: kind === used,
        run: () => pick(kind),
      }))}
    />
  );
};
