import { DEFAULT_REMINDER, REMINDER_LABELS, REMINDERS } from '@visor/shared/calendar/calendar';
import { SelectField } from '@visor/ui/controls/SelectField';
import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';
import { SettingSwitch } from './SettingSwitch';

type ReminderSwitchProps = SettingsGroupProps & {
  name: 'eventNotifications' | 'todoNotifications';
  label: string;
  description?: string;
};

const ReminderSwitch: FC<ReminderSwitchProps> = ({ name, label, description, value, disabled }) => {
  const changes = useSettingChanges();

  return (
    <SettingSwitch
      label={label}
      description={description}
      settingId={name}
      isSelected={value[name] !== false}
      onChange={(on) =>
        changes.set(name, on ? undefined : false, turnFailure(on, label.toLowerCase()))
      }
      isDisabled={disabled}
    />
  );
};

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
    <ReminderSwitch {...group} name="eventNotifications" label="Event reminders" />
    <ReminderSwitch
      {...group}
      name="todoNotifications"
      label="Todo reminders"
      description="Needs you still lists them."
    />
  </>
);
