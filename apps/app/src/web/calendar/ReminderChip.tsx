import { type Reminder, REMINDER_LABELS, REMINDERS } from '@visor/shared/calendar';
import { PropertyChip } from '@visor/ui/PropertyChip';
import { Bell, BellOff } from 'lucide-react';
import type { FC } from 'react';
import { Label, Radio, RadioGroup } from 'react-aria-components';

// The RadioGroup's value for an event that takes the default.
const DEFAULT = 'default';

/** What an event without its own reminder gets: the owner's default, or the morning of if all day. */
const defaultReminderLabel = (allDay: boolean, fallback: Reminder) =>
  allDay ? 'Morning of' : REMINDER_LABELS[fallback];

type ReminderChoicesProps = Pick<ReminderChipProps, 'value' | 'onChange' | 'isDisabled'> & {
  placeholder: string;
};

const ReminderChoices: FC<ReminderChoicesProps> = ({
  value,
  placeholder,
  onChange,
  isDisabled,
}) => (
  <RadioGroup
    className="reminder-choices"
    value={value ?? DEFAULT}
    isDisabled={isDisabled}
    onChange={(next) => {
      if (next === DEFAULT) onChange(undefined);
      else onChange(REMINDERS.find((reminder) => reminder === next));
    }}
  >
    <Label className="sr-only">Remind me</Label>
    <Radio className="radio-row" value={DEFAULT}>
      <span className="radio-indicator" aria-hidden="true" />
      Default ({placeholder.toLowerCase()})
    </Radio>
    {REMINDERS.map((reminder) => (
      <Radio key={reminder} className="radio-row" value={reminder}>
        <span className="radio-indicator" aria-hidden="true" />
        {REMINDER_LABELS[reminder]}
      </Radio>
    ))}
  </RadioGroup>
);

type ReminderChipProps = {
  value: Reminder | undefined;
  allDay: boolean;
  /** The owner's default from Settings. */
  fallback: Reminder;
  onChange: (reminder: Reminder | undefined) => void;
  isDisabled?: boolean;
};

/** Remind me, as a property chip: an event's own lead, or its default shown faintly. */
export const ReminderChip: FC<ReminderChipProps> = ({
  value,
  allDay,
  fallback,
  onChange,
  isDisabled,
}) => {
  const placeholder = defaultReminderLabel(allDay, fallback);
  const Icon = (value ?? (allDay ? undefined : fallback)) === 'none' ? BellOff : Bell;

  return (
    <PropertyChip
      label="Remind me"
      value={value && REMINDER_LABELS[value]}
      placeholder={placeholder}
      icon={<Icon size={15} aria-hidden="true" />}
      isDisabled={isDisabled}
    >
      <ReminderChoices
        value={value}
        placeholder={placeholder}
        onChange={onChange}
        isDisabled={isDisabled}
      />
    </PropertyChip>
  );
};
