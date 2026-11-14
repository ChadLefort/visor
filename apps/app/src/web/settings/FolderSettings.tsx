import { Input } from '@visor/ui/controls';
import type { FC } from 'react';
import { FieldError, Label, TextField } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';

export const FolderSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <fieldset className="settings-section">
    <legend>Folders</legend>
    <TextField
      className="field"
      name="skillsRoot"
      data-setting-id="skillsRoot"
      value={value.skillsRoot}
      onChange={(skillsRoot) => onChange({ skillsRoot })}
      isRequired
      isDisabled={disabled}
      maxLength={4096}
      data-setting-field
    >
      <Label>Skills directory</Label>
      <Input />
      <FieldError />
    </TextField>
    <TextField
      className="field"
      name="agentsRoot"
      data-setting-id="agentsRoot"
      value={value.agentsRoot}
      onChange={(agentsRoot) => onChange({ agentsRoot })}
      isRequired
      isDisabled={disabled}
      maxLength={4096}
      data-setting-field
    >
      <Label>Agents directory</Label>
      <Input />
      <FieldError />
    </TextField>
  </fieldset>
);
