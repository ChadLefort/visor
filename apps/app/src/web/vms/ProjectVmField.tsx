import { runsInLabel, vmChoices, withVmInUse } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { SelectMenu } from '@visor/ui/controls/SelectMenu';
import type { FC } from 'react';
import { Label, ListBoxItem, Select, Text } from 'react-aria-components';

import { useKnownVms } from './hooks';

const HOST = 'host';

type ProjectVmFieldProps = {
  path: string;
  value: string | null;
  onChange: (vm: string | null) => void;
  disabled: boolean;
};

export const ProjectVmField: FC<ProjectVmFieldProps> = ({ path, value, onChange, disabled }) => {
  const choices = withVmInUse(vmChoices(useKnownVms(), path), value);

  return (
    <Select
      className="field"
      value={value ?? HOST}
      onChange={(key) => onChange(key === HOST ? null : String(key))}
      isDisabled={disabled}
    >
      <Label>{VM_WORDS.runsIn}</Label>
      <SelectMenu>
        <ListBoxItem id={HOST}>{runsInLabel(null)}</ListBoxItem>
        {choices.map((choice) => (
          <ListBoxItem key={choice.folder} id={choice.folder}>
            {choice.label}
          </ListBoxItem>
        ))}
      </SelectMenu>
      <Text slot="description">{VM_WORDS.project}</Text>
    </Select>
  );
};
