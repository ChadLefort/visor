import { DEFAULT_REMINDER, REMINDER_LABELS, REMINDERS } from '@visor/shared/calendar/calendar';
import type { Reminder } from '@visor/shared/calendar/calendar';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Text,
} from 'react-aria-components';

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
  <Select
    className="field settings-narrow"
    name="eventReminder"
    data-setting-id="eventReminder"
    value={value.eventReminder ?? DEFAULT_REMINDER}
    isDisabled={disabled}
    onChange={(key) => {
      const eventReminder: Reminder | undefined = REMINDERS.find((item) => item === key);

      if (eventReminder) onChange({ eventReminder });
    }}
  >
    <Label>Default event reminder</Label>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        {REMINDERS.map((reminder) => (
          <ListBoxItem key={reminder} id={reminder}>
            {REMINDER_LABELS[reminder]}
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
    <Text slot="description">For events without their own. All-day ones remind that morning.</Text>
  </Select>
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
