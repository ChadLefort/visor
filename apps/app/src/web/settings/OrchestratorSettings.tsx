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
        name="orchestrator"
        setting="orchestrator"
        isSelected={value.orchestrator === true}
        onChange={(on) =>
          changes.set('orchestrator', on || undefined, turnFailure(on, 'Orchestrator'))
        }
        isDisabled={disabled}
        label="Orchestrator"
        description="Let a conversation split its work into separate conversations and bring it back together. Workflows gain a split lane."
      />
    </fieldset>
  );
};
