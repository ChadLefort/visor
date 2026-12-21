import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { useVms } from './hooks';

const OWN = 'own';

const folderName = (folder: string) => folder.split('/').at(-1) ?? folder;

type VmPickerProps = {
  value: string | undefined;
  onChange: (folder: string | undefined) => void;
  isDisabled?: boolean;
};

export const VmPicker: FC<VmPickerProps> = ({ value, onChange, isDisabled }) => {
  const { data: vms = [] } = useVms(true);
  const label = value ? folderName(value) : 'Its own VM';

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
          <MenuItem id={OWN} textValue="Its own VM">
            <Text slot="label">Its own VM</Text>
            <Text slot="description">Made for this worktree</Text>
          </MenuItem>
          {vms.map((vm) => (
            <MenuItem key={vm.folder} id={vm.folder} textValue={folderName(vm.folder)}>
              <Text slot="label">{folderName(vm.folder)}</Text>
              <Text slot="description">{vm.folder}</Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
