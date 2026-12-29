import { useQuery } from '@tanstack/react-query';
import type { NewChatPlace } from '@visor/shared/chats/chats';
import { pickedRunsIn, runsInLabel } from '@visor/shared/vms/runs-in';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { errorText } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, Folder, Laptop, Server } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { useInstalledTools } from '~/web/data/installed-tools';

import { runsInOptions } from './hooks';

const HOST = 'host';

type RunsInMenuProps = RunsIn & {
  onChange: (vm: string | null) => void;
  note?: string;
  placement: 'top start' | 'bottom end';
};

const RunsInMenu: FC<RunsInMenuProps> = ({ choices, vm, onChange, note, placement }) => (
  <ResponsivePopover
    title={VM_WORDS.runsIn}
    className="run-actions-popover where-popover"
    placement={placement}
  >
    <Menu
      className="run-actions-menu where-menu"
      aria-label={VM_WORDS.runsIn}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[vm ?? HOST]}
      onAction={(key) => onChange(key === HOST ? null : String(key))}
      renderEmptyState={() => <p className="picker-note">{note}</p>}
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
);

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
      <RunsInMenu choices={choices} vm={vm} onChange={onChange} placement="top start" />
    </MenuTrigger>
  );
};

type CompactRunsInProps = {
  place: NewChatPlace;
  picked: string | null | undefined;
  onChange: (vm: string | null) => void;
  isDisabled?: boolean;
};

export const CompactRunsIn: FC<CompactRunsInProps> = ({ place, picked, onChange, isDisabled }) => {
  const [open, setOpen] = useState(false);
  const { data, error } = useQuery({ ...runsInOptions(place), enabled: open });
  const vm = data ? pickedRunsIn(data, picked) : (picked ?? null);

  if (useInstalledTools()?.vm !== true) return null;

  const label =
    picked === undefined && !data
      ? VM_WORDS.runsIn
      : `${VM_WORDS.runsIn}: ${data?.choices.find((choice) => choice.vm === vm)?.label ?? runsInLabel(vm)}`;

  const Icon = picked === undefined && !data ? Folder : vm ? Server : Laptop;
  const note = error ? errorText(error) : data ? VM_WORDS.onlyHere : 'Loading...';

  return (
    <MenuTrigger isOpen={open} onOpenChange={setOpen}>
      <IconButton label={label} isDisabled={isDisabled}>
        <Icon size={16} aria-hidden="true" />
      </IconButton>
      <RunsInMenu
        choices={data?.choices ?? []}
        vm={vm}
        onChange={onChange}
        note={note}
        placement="bottom end"
      />
    </MenuTrigger>
  );
};
