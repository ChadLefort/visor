import { DAY_NAMES } from '@visor/shared/crons/cron-schedule';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField, CheckboxGroup, Label } from 'react-aria-components';

// Monday first, as a week reads; days count from Sunday, like `Date.getDay()`.
const WEEK = [1, 2, 3, 4, 5, 6, 0];

type DayPickerProps = {
  days: number[];
  onChange: (days: number[]) => void;
  isDisabled?: boolean;
  isRequired?: boolean;
};

export const DayPicker: FC<DayPickerProps> = ({ days, onChange, isDisabled, isRequired }) => (
  <CheckboxGroup
    className="field"
    value={days.map(String)}
    onChange={(chosen) => onChange(chosen.map(Number).toSorted((a, b) => a - b))}
    isDisabled={isDisabled}
    isRequired={isRequired}
    isInvalid={isRequired && !days.length}
    data-setting-field
  >
    <Label>Days</Label>
    <div className="day-picker">
      {WEEK.map((day) => (
        <CheckboxField value={String(day)} key={day} aria-label={DAY_NAMES[day]}>
          <CheckboxButton className="day-picker-day">{DAY_NAMES[day]?.slice(0, 3)}</CheckboxButton>
        </CheckboxField>
      ))}
    </div>
  </CheckboxGroup>
);
