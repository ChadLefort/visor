import { runsInLabel } from '@visor/shared/vms/runs-in';
import type { VmChoice } from '@visor/shared/vms/runs-in';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, Laptop, Server } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

const HOST = 'host';

type RunsInChipProps = {
  choices: VmChoice[];
  vm: string | null;
  onChange: (vm: string | null) => void;
  isDisabled?: boolean;
};

export const RunsInChip: FC<RunsInChipProps> = ({ choices, vm, onChange, isDisabled }) => {
  if (!choices.length) return null;

  const label = runsInLabel(vm, choices);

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
          <MenuItem id={HOST} textValue={runsInLabel(null)}>
            <Laptop size={16} aria-hidden="true" />
            <Text slot="label">{runsInLabel(null)}</Text>
          </MenuItem>
          {choices.map((choice) => (
            <MenuItem key={choice.folder} id={choice.folder} textValue={choice.label}>
              <Server size={16} aria-hidden="true" />
              <Text slot="label">{choice.label}</Text>
              <Text slot="description" className="where-path">
                {choice.description}
              </Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
