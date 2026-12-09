import { MAX_SETTING_TEXT } from '@visor/shared/settings/settings';
import { Input } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { FieldError, Label, TextField } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';

export const SkillsRootField: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <TextField
    className="field"
    name="skillsRoot"
    data-setting-id="skillsRoot"
    value={value.skillsRoot}
    onChange={(skillsRoot) => onChange({ skillsRoot })}
    isRequired
    isDisabled={disabled}
    maxLength={MAX_SETTING_TEXT}
  >
    <Label>Skills directory</Label>
    <Input />
    <FieldError />
  </TextField>
);

type AgentsRootProps = SettingsGroupProps & {
  standIn?: boolean;
};

export const AgentsRootField: FC<AgentsRootProps> = ({ value, onChange, disabled, standIn }) => (
  <TextField
    className="field"
    name="agentsRoot"
    data-setting-id={standIn ? undefined : 'agentsRoot'}
    value={value.agentsRoot}
    onChange={(agentsRoot) => onChange({ agentsRoot })}
    isRequired
    isDisabled={disabled}
    maxLength={MAX_SETTING_TEXT}
  >
    <Label>Agents directory</Label>
    <Input />
    <FieldError />
  </TextField>
);
