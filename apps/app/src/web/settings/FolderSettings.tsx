import { Input } from '@visor/ui/controls';
import type { FC } from 'react';
import { FieldError, Label, TextField } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';

/** Where the skills Tools, skills and MCP lists are read from, over that list. */
export const SkillsRootField: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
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
);

type AgentsRootProps = SettingsGroupProps & {
  /** The field's shape while its page loads, which a settings search waits past. */
  standIn?: boolean;
};

/** Where the subagents every project gets are read from, with that list. */
export const AgentsRootField: FC<AgentsRootProps> = ({ value, onChange, disabled, standIn }) => (
  <TextField
    className="field"
    name="agentsRoot"
    data-setting-id={standIn ? undefined : 'agentsRoot'}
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
);
