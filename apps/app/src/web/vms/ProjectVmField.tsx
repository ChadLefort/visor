import { repositoryName } from '@visor/shared/projects/project-groups';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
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

import { useCreateProjectVm, useVmsHolding } from './hooks';

const HOST = 'host';

type ProjectVmFieldProps = {
  path: string;
  value: string | null;
  onChange: (vm: string | null) => void;
  disabled: boolean;
};

export const ProjectVmField: FC<ProjectVmFieldProps> = ({ path, value, onChange, disabled }) => {
  const { installed, vms } = useVmsHolding(path);
  const create = useCreateProjectVm();

  if (!installed && !value) return null;

  const folders = [...new Set([...vms.map((vm) => vm.folder), ...(value ? [value] : [])])];

  return (
    <div className="project-vm">
      <Select
        className="field"
        value={value ?? HOST}
        onChange={(key) => onChange(key === HOST || key === null ? null : String(key))}
        isDisabled={disabled || create.isPending}
      >
        <Label>Runs in</Label>
        <Button className="select-trigger">
          <SelectValue />
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
        <Popover className="popover">
          <ListBox>
            <ListBoxItem id={HOST}>This computer</ListBoxItem>
            {folders.map((folder) => (
              <ListBoxItem key={folder} id={folder} textValue={`${repositoryName(folder)} VM`}>
                {repositoryName(folder)} VM
              </ListBoxItem>
            ))}
          </ListBox>
        </Popover>
        <Text slot="description">
          Where new chats and worktrees in this project run their commands. Git and pull requests
          stay on this computer.
        </Text>
      </Select>
      {installed && !folders.includes(path) && (
        <Button
          className="button"
          isDisabled={disabled || create.isPending}
          onPress={() => create.mutate(path, { onSuccess: (vm) => onChange(vm.folder) })}
        >
          {create.isPending ? 'Making its VM…' : 'Make a VM for this project'}
        </Button>
      )}
      {create.error && <ErrorNotice>{errorText(create.error)}</ErrorNotice>}
    </div>
  );
};
