import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';

export const OrchestratorSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section">
      <legend>Orchestrator</legend>
      <SwitchField
        name="orchestrator"
        isSelected={value.orchestrator === true}
        onChange={(on) =>
          changes.set('orchestrator', on || undefined, turnFailure(on, 'Orchestrator'))
        }
        isDisabled={disabled}
      >
        <SwitchButton className="switch" data-setting-id="orchestrator" data-setting-field>
          <span className="settings-switch-label" data-setting-label>
            <strong>Orchestrator</strong>
            <span>
              Lets tickets and local tasks split into runs through a split lane. Any chat can start
              runs without it.
            </span>
          </span>
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
    </fieldset>
  );
};
