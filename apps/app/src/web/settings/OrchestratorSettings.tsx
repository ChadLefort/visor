import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { SavedSwitch } from './SavedSwitch';

export const OrchestratorSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = (props) => (
  <fieldset className="settings-section">
    <legend>Orchestrator</legend>
    <SavedSwitch
      {...props}
      name="orchestrator"
      label="Orchestrator"
      what="Orchestrator"
      description="Splits tickets and local tasks into runs. Any chat can start runs without it."
    />
  </fieldset>
);
