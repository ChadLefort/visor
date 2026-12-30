import { DEFAULT_REMINDER, REMINDER_LABELS, REMINDERS } from '@visor/shared/calendar/calendar';
import { SelectField } from '@visor/ui/controls/SelectField';
import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { SavedSwitch } from './SavedSwitch';

const DefaultReminderField: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <SelectField
    className="field settings-narrow"
    name="eventReminder"
    data-setting-id="eventReminder"
    label="Default event reminder"
    items={REMINDERS.map((id) => ({ id, name: REMINDER_LABELS[id] }))}
    value={value.eventReminder ?? DEFAULT_REMINDER}
    onChange={(eventReminder) => onChange({ eventReminder })}
    isDisabled={disabled}
    description="For events without their own. All-day ones remind that morning."
  />
);

export const ReminderSettings: FC<SettingsGroupProps> = (group) => (
  <>
    <DefaultReminderField {...group} />
    <SavedSwitch
      {...group}
      name="eventNotifications"
      label="Event reminders"
      what="event reminders"
      onByDefault
    />
    <SavedSwitch
      {...group}
      name="todoNotifications"
      label="Todo reminders"
      what="todo reminders"
      onByDefault
      description="Needs you still lists them."
    />
  </>
);
