import { objectKeys } from '@visor/shared/object-keys';
import { IconButton } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import type { RuntimeOption } from './workspace-runtimes';

type WorkspaceRuntimeChoiceProps<K extends string> = {
  options: Record<K, RuntimeOption>;
  /** Which of them the menu lists; all without it. */
  offered?: readonly K[];
  value: K;
  onChange: (value: K) => void;
  isDisabled?: boolean;
  compact?: boolean;
};

export const WorkspaceRuntimeChoice = <K extends string>({
  options,
  offered = objectKeys(options),
  value,
  onChange,
  isDisabled,
  compact,
}: WorkspaceRuntimeChoiceProps<K>) => {
  const { label, icon: Icon } = options[value];

  return (
    <MenuTrigger>
      {compact ? (
        <IconButton label={`Runs in: ${label}`} isDisabled={isDisabled}>
          <Icon size={16} aria-hidden="true" />
        </IconButton>
      ) : (
        <Button
          className="button button-quiet"
          aria-label={`Runs in: ${label}`}
          isDisabled={isDisabled}
        >
          <Icon size={15} aria-hidden="true" />
          {label}
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
      )}
      <ResponsivePopover title="Runs in" className="run-actions-popover" placement="bottom end">
        <Menu
          className="run-actions-menu"
          aria-label="Runs in"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[value]}
          onAction={(key) => {
            const runtime = offered.find((id) => id === key);

            if (runtime) onChange(runtime);
          }}
        >
          {offered.map((id) => {
            const runtime = options[id];

            return (
              <MenuItem key={id} id={id} textValue={runtime.label}>
                <runtime.icon size={16} aria-hidden="true" />
                <Text slot="label">{runtime.label}</Text>
                <Text slot="description">{runtime.description}</Text>
              </MenuItem>
            );
          })}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
