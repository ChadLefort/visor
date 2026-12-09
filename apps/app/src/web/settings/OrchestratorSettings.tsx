import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';
import { SettingSwitch } from './SettingSwitch';

export const OrchestratorSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section">
      <legend>Orchestrator</legend>
      <SettingSwitch
        label="Orchestrator"
        description="Lets tickets and local tasks split into runs through a split lane. Any chat can start runs without it."
        settingId="orchestrator"
        isSelected={value.orchestrator === true}
        onChange={(on) =>
          changes.set('orchestrator', on || undefined, turnFailure(on, 'Orchestrator'))
        }
        isDisabled={disabled}
      />
    </fieldset>
  );
};
