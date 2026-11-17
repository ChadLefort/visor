import type { FC } from 'react';
import { Switch } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';

// A switch on its own, so it saves the moment it changes, like the other switches.
export const OrchestratorSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section">
      <legend>Orchestrator</legend>
      <Switch
        className="switch"
        name="orchestrator"
        data-setting-id="orchestrator"
        isSelected={value.orchestrator === true}
        onChange={(on) =>
          changes.set('orchestrator', on || undefined, turnFailure(on, 'Orchestrator'))
        }
        isDisabled={disabled}
        data-setting-field
      >
        <span className="settings-switch-label" data-setting-label>
          <strong>Orchestrator</strong>
          <span>
            Let tickets and Board tasks split into runs through a split lane in their workflow. Any
            chat can start runs without it.
          </span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </Switch>
    </fieldset>
  );
};
