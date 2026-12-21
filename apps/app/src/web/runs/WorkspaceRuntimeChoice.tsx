import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { objectKeys, ownKey } from '@visor/shared/object-keys';
import { IconButton } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { RUNTIMES } from './workspace-runtimes';

type WorkspaceRuntimeChoiceProps = {
  value: WorkspaceRuntime;
  onChange: (value: WorkspaceRuntime) => void;
  isDisabled?: boolean;
  compact?: boolean;
};

export const WorkspaceRuntimeChoice: React.FC<WorkspaceRuntimeChoiceProps> = ({
  value,
  onChange,
  isDisabled,
  compact,
}) => {
  const { label, icon: Icon } = RUNTIMES[value];

  return (
    <MenuTrigger>
      {compact ? (
        <IconButton label={`Workspace runtime: ${label}`} isDisabled={isDisabled}>
          <Icon size={16} aria-hidden="true" />
        </IconButton>
      ) : (
        <Button
          className="button button-quiet"
          aria-label={`Workspace runtime: ${label}`}
          isDisabled={isDisabled}
        >
          <Icon size={15} aria-hidden="true" />
          {label}
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
      )}
      <ResponsivePopover
        title="Workspace runtime"
        className="run-actions-popover"
        placement="bottom end"
      >
        <Menu
          className="run-actions-menu"
          aria-label="Workspace runtime"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[value]}
          onAction={(key) => {
            const runtime = ownKey(RUNTIMES, String(key));

            if (runtime) onChange(runtime);
          }}
        >
          {objectKeys(RUNTIMES).map((id) => {
            const runtime = RUNTIMES[id];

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
