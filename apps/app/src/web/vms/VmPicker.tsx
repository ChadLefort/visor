import { repositoryName } from '@visor/shared/projects/project-groups';
import { OWN_VM } from '@visor/shared/vms/runs-in';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { useVmsHolding } from './hooks';

const OWN = 'own';

type VmPickerProps = {
  folder: string | undefined;
  value: string | undefined;
  onChange: (folder: string | undefined) => void;
  isDisabled?: boolean;
};

export const VmPicker: FC<VmPickerProps> = ({ folder, value, onChange, isDisabled }) => {
  const { vms } = useVmsHolding(folder);
  const label = value ? repositoryName(value) : OWN_VM.label;

  return (
    <MenuTrigger>
      <Button className="button button-quiet" aria-label={`VM: ${label}`} isDisabled={isDisabled}>
        {label}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover title="VM" className="run-actions-popover" placement="bottom end">
        <Menu
          className="run-actions-menu"
          aria-label="VM"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[value ?? OWN]}
          onAction={(key) => onChange(key === OWN ? undefined : String(key))}
        >
          <MenuItem id={OWN} textValue={OWN_VM.label}>
            <Text slot="label">{OWN_VM.label}</Text>
            <Text slot="description">{OWN_VM.description}</Text>
          </MenuItem>
          {vms.map((vm) => (
            <MenuItem key={vm.folder} id={vm.folder} textValue={repositoryName(vm.folder)}>
              <Text slot="label">{repositoryName(vm.folder)}</Text>
              <Text slot="description">{vm.folder}</Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
