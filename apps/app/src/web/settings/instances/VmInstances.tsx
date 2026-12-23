import { VM_INSTANCES } from '@visor/shared/link/link-words';
import type { FC } from 'react';

import { useInstalledTools } from '~/web/data/installed-tools';

import type { SettingsGroupProps } from '../draft';
import { useSettingChanges } from '../setting-changes';
import { SettingSwitch } from '../SettingSwitch';

type VmInstancesProps = Pick<SettingsGroupProps, 'value' | 'disabled'>;

const { setting, label, description, failed } = VM_INSTANCES;

export const VmInstances: FC<VmInstancesProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();

  if (!useInstalledTools()?.vm) return null;

  return (
    <SettingSwitch
      label={label}
      description={description}
      settingId={setting}
      isSelected={value.vmsUseInstances === true}
      onChange={(on) => changes.set(setting, on || undefined, failed)}
      isDisabled={disabled}
    />
  );
};
