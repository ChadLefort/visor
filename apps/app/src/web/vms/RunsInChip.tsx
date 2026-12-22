import { repositoryName } from '@visor/shared/projects/project-groups';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, Laptop, Server } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { useVmsHolding } from './hooks';

const HOST = 'host';

type RunsInChipProps = {
  folder: string | undefined;
  vm: string | null;
  onChange: (vm: string | null) => void;
  isDisabled?: boolean;
};

export const RunsInChip: FC<RunsInChipProps> = ({ folder, vm, onChange, isDisabled }) => {
  const { vms } = useVmsHolding(folder);

  if (!vm && !vms.length) return null;

  const label = vm ? `${repositoryName(vm)} VM` : 'This computer';
  const Icon = vm ? Server : Laptop;

  return (
    <MenuTrigger>
      <Button
        className="filter-chip where-chip"
        aria-label={`Runs in: ${label}`}
        isDisabled={isDisabled}
      >
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown size={14} className="where-chevron" aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Runs in"
        className="run-actions-popover where-popover"
        placement="top start"
      >
        <Menu
          className="run-actions-menu where-menu"
          aria-label="Runs in"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[vm ?? HOST]}
          onAction={(key) => onChange(key === HOST ? null : String(key))}
        >
          <MenuItem id={HOST} textValue="This computer">
            <Laptop size={16} aria-hidden="true" />
            <Text slot="label">This computer</Text>
          </MenuItem>
          {vms.map(({ folder: id }) => (
            <MenuItem key={id} id={id} textValue={`${repositoryName(id)} VM`}>
              <Server size={16} aria-hidden="true" />
              <Text slot="label">{repositoryName(id)} VM</Text>
              <Text slot="description" className="where-path">
                {id}
              </Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
