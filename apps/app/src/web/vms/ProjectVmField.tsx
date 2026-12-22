import { runsInLabel, vmChoices, withVmInUse } from '@visor/shared/vms/runs-in';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Text,
} from 'react-aria-components';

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

  if (!choices.length) return null;

  return (
    <Select
      className="field"
      value={value ?? HOST}
      onChange={(key) => onChange(key === HOST ? null : String(key))}
      isDisabled={disabled}
    >
      <Label>Runs in</Label>
      <Button className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox>
          <ListBoxItem id={HOST}>{runsInLabel(null)}</ListBoxItem>
          {choices.map((choice) => (
            <ListBoxItem key={choice.folder} id={choice.folder}>
              {choice.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
      <Text slot="description">
        Where new chats in this project run. A new VM is made with the first one, and works on its
        own copy of the code.
      </Text>
    </Select>
  );
};
