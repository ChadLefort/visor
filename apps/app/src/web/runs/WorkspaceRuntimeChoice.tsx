import type { WorkspaceRuntime } from '@visor/shared/types';
import { Button, IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown, Container, Laptop, type LucideIcon } from 'lucide-react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

type WorkspaceRuntimeChoiceProps = {
  value: WorkspaceRuntime;
  onChange: (value: WorkspaceRuntime) => void;
  isDisabled?: boolean;
  /** Just the icon, with the runtime as its tooltip, for tight rows like the sidebar's. */
  compact?: boolean;
};

const RUNTIMES: Record<WorkspaceRuntime, { label: string; description: string; icon: LucideIcon }> =
  {
    host: { label: 'Host', description: 'Runs on this Mac', icon: Laptop },
    container: {
      label: 'Dev container',
      description: 'Its own Docker stack and database',
      icon: Container,
    },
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
            if (key === 'host' || key === 'container') onChange(key);
          }}
        >
          {(Object.keys(RUNTIMES) as WorkspaceRuntime[]).map((id) => {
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
