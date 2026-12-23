import { runsInLabel } from '@visor/shared/vms/runs-in';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, Laptop, Server } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

const HOST = 'host';

type RunsInChipProps = RunsIn & {
  onChange: (vm: string | null) => void;
  isDisabled?: boolean;
};

export const RunsInChip: FC<RunsInChipProps> = ({ choices, vm, onChange, isDisabled }) => {
  if (!choices.length) return null;

  const label = choices.find((choice) => choice.vm === vm)?.label ?? runsInLabel(vm);

  const Icon = vm ? Server : Laptop;

  return (
    <MenuTrigger>
      <Button
        className="filter-chip where-chip"
        aria-label={`${VM_WORDS.runsIn}: ${label}`}
        isDisabled={isDisabled}
      >
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown size={14} className="where-chevron" aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title={VM_WORDS.runsIn}
        className="run-actions-popover where-popover"
        placement="top start"
      >
        <Menu
          className="run-actions-menu where-menu"
          aria-label={VM_WORDS.runsIn}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[vm ?? HOST]}
          onAction={(key) => onChange(key === HOST ? null : String(key))}
        >
          {choices.map((choice) => (
            <MenuItem key={choice.vm ?? HOST} id={choice.vm ?? HOST} textValue={choice.label}>
              {choice.vm ? (
                <Server size={16} aria-hidden="true" />
              ) : (
                <Laptop size={16} aria-hidden="true" />
              )}
              <Text slot="label">{choice.label}</Text>
              {choice.description && (
                <Text slot="description" className="where-path">
                  {choice.description}
                </Text>
              )}
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
