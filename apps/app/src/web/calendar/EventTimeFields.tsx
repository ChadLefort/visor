import { parseDate, parseDateTime } from '@internationalized/date';
import type { DateValue } from '@internationalized/date';
import { useSelector } from '@tanstack/react-form';
import { tryParse } from '@visor/shared/try-parse';
import { DatePickerField } from '@visor/ui/forms/DatePickerField';
import { TimeZoneField } from '@visor/ui/forms/TimeZoneField';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import { changeAllDay, eventProblems, moveStart } from './event-draft';
import type { EventForm } from './useEventForm';

const parsed = (value: string, allDay: boolean): DateValue | null =>
  (value && tryParse(() => (allDay ? parseDate(value) : parseDateTime(value)))) || null;

type EventTimeFieldsProps = { draft: EventForm };

type EventDayFieldsProps = EventTimeFieldsProps & { allDay: boolean };

const EventDayFields: FC<EventDayFieldsProps> = ({ draft: { form, pending }, allDay }) => {
  const values = useSelector(form.store, (state) => state.values);
  const granularity = allDay ? 'day' : 'minute';

  const text = (value: { toString: () => string } | null) =>
    value ? value.toString().slice(0, allDay ? 10 : 16) : '';

  return (
    <>
      <DatePickerField
        label={allDay ? 'First day' : 'Starts'}
        value={parsed(values.start, allDay)}
        onChange={(value) => {
          const moved = moveStart(form.state.values, text(value));

          form.setFieldValue('start', moved.start);
          form.setFieldValue('end', moved.end);
        }}
        granularity={granularity}
        isDisabled={pending}
        isRequired
      />
      <DatePickerField
        label={allDay ? 'Last day' : 'Ends'}
        value={parsed(values.end, allDay)}
        onChange={(value) => form.setFieldValue('end', text(value))}
        granularity={granularity}
        isDisabled={pending}
        isRequired
        error={eventProblems(values).end}
      />
    </>
  );
};

export const EventTimeFields: FC<EventTimeFieldsProps> = ({ draft }) => {
  const { form, pending } = draft;
  const allDay = useSelector(form.store, (state) => state.values.allDay);

  return (
    <div className="calendar-event-time">
      <SwitchField
        isSelected={allDay}
        isDisabled={pending}
        onChange={(next) => {
          const changed = changeAllDay(form.state.values, next);

          form.setFieldValue('allDay', changed.allDay);
          form.setFieldValue('start', changed.start);
          form.setFieldValue('end', changed.end);
        }}
      >
        <SwitchButton className="switch">
          <span>All day</span>
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
      <EventDayFields key={allDay ? 'days' : 'times'} draft={draft} allDay={allDay} />
      {!allDay && (
        <form.Field name="timeZone">
          {(field) => (
            <TimeZoneField
              value={field.state.value}
              onChange={field.handleChange}
              isDisabled={pending}
            />
          )}
        </form.Field>
      )}
    </div>
  );
};
