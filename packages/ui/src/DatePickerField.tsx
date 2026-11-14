import type { DateValue } from '@internationalized/date';
import { CalendarDays } from 'lucide-react';
import {
  DateInput,
  DatePicker,
  type DatePickerProps,
  DateSegment,
  Dialog,
  FieldError,
  Group,
  Label,
  Popover,
} from 'react-aria-components';

import { Button } from './controls';
import { MonthCalendar } from './MonthCalendar';

type DatePickerFieldProps<T extends DateValue> = Pick<
  DatePickerProps<T>,
  'value' | 'onChange' | 'minValue' | 'isDisabled' | 'isRequired'
> & {
  label: string;
  /** Days alone, or a date and time to the minute. */
  granularity?: 'day' | 'minute';
  /** Why the value doesn't work, shown under the field. */
  error?: string;
};

/** A date, or date and time, typed by segment or picked from a calendar in a popover. */
export const DatePickerField = <T extends DateValue>({
  label,
  value,
  onChange,
  granularity = 'day',
  minValue,
  isDisabled,
  isRequired,
  error,
}: DatePickerFieldProps<T>) => (
  <DatePicker
    className="field"
    value={value}
    onChange={onChange}
    granularity={granularity}
    minValue={minValue}
    isDisabled={isDisabled}
    isRequired={isRequired}
    isInvalid={Boolean(error)}
    data-setting-field
  >
    <Label>{label}</Label>
    <Group className="date-group">
      <DateInput className="date-input">
        {(segment) => <DateSegment className="date-segment" segment={segment} />}
      </DateInput>
      <Button className="icon-button date-picker-button" aria-label="Choose a date">
        <CalendarDays size={17} />
      </Button>
    </Group>
    <FieldError>{error}</FieldError>
    <Popover className="popover calendar-popover" placement="bottom end">
      <Dialog className="calendar-dialog" aria-label="Choose a date">
        <MonthCalendar />
      </Dialog>
    </Popover>
  </DatePicker>
);
