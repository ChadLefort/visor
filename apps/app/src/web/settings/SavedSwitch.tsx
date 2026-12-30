import type { SettingId, SettingsValues } from '@visor/shared/settings/settings';
import type { FC, ReactNode } from 'react';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';
import { SettingSwitch } from './SettingSwitch';

type SwitchSettingId = {
  [Key in SettingId]-?: NonNullable<SettingsValues[Key]> extends boolean ? Key : never;
}[SettingId];

type SavedSwitchProps = Pick<SettingsGroupProps, 'value' | 'disabled'> & {
  name: SwitchSettingId;
  label: string;
  what: string;
  description?: ReactNode;
  onByDefault?: boolean;
};

export const SavedSwitch: FC<SavedSwitchProps> = ({
  name,
  label,
  what,
  description,
  onByDefault = false,
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <SettingSwitch
      label={label}
      description={description}
      settingId={name}
      isSelected={value[name] ?? onByDefault}
      onChange={(on) =>
        changes.set(name, on === onByDefault ? undefined : on, turnFailure(on, what))
      }
      isDisabled={disabled}
    />
  );
};
