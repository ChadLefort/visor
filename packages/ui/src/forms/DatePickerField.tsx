import type { DateValue } from '@internationalized/date';
import { CalendarDays } from 'lucide-react';
import {
  DateInput,
  DatePicker,
  DateSegment,
  Dialog,
  FieldError,
  Group,
  Label,
  Popover,
} from 'react-aria-components';
import type { DatePickerProps } from 'react-aria-components';

import { Button } from '../controls/controls';
import { MonthCalendar } from './MonthCalendar';

type DatePickerFieldProps<T extends DateValue> = Pick<
  DatePickerProps<T>,
  'value' | 'onChange' | 'minValue' | 'isDisabled' | 'isRequired'
> & {
  label: string;
  granularity?: 'day' | 'minute';
  error?: string;
};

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
