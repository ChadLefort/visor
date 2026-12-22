import { WEEK_DAYS } from '@visor/shared/crons/crons';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField, CheckboxGroup, Label } from 'react-aria-components';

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
  >
    <Label>Days</Label>
    <div className="day-picker">
      {WEEK_DAYS.map(({ day, name }) => (
        <CheckboxField value={String(day)} key={day} aria-label={name}>
          <CheckboxButton className="day-picker-day">{name.slice(0, 3)}</CheckboxButton>
        </CheckboxField>
      ))}
    </div>
  </CheckboxGroup>
);
