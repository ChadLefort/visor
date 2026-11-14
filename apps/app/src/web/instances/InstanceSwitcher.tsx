import { Button } from '@visor/ui/controls';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronsUpDown } from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import {
  type InstanceChoice,
  switchInstance,
  useInstanceAvailability,
  useLinkedNowErrors,
} from './useInstances';

import './assets/instances.css';

type Availability = ReturnType<typeof useInstanceAvailability>;

const statusOf = (instance: InstanceChoice, availability: Availability) => {
  if (availability.checking && !instance.current && !instance.local) return 'checking';

  if (availability.instances.some((item) => item.url === instance.url)) return 'online';

  if (availability.unavailable.some((item) => item.url === instance.url)) return 'offline';

  return 'checking';
};

const STATUS = { online: 'Online', offline: 'Offline', checking: 'Checking' };

type InstanceOptionProps = {
  instance: InstanceChoice;
  availability: Availability;
  /** Why it couldn't say what it has on, when it answers otherwise. */
  error?: string;
};

const InstanceOption: FC<InstanceOptionProps> = ({ instance, availability, error }) => {
  const status = statusOf(instance, availability);
  // Offline already says why.
  const problem = status === 'offline' ? undefined : error;

  return (
    <MenuItem
      id={instance.url}
      textValue={instance.name}
      aria-label={`${instance.name}, ${STATUS[status]}`}
    >
      <InstanceBadge {...instance} />
      <Text slot="label">
        {instance.name}
        {instance.local && <span className="instance-local"> (This system)</span>}
      </Text>
      <span className="instance-availability" aria-hidden="true">
        <span className="instance-status" data-state={status} title={STATUS[status]} />
        {status === 'offline' && <span>Offline</span>}
      </span>
      {problem && <Text slot="description">{problem}</Text>}
    </MenuItem>
  );
};

export const InstanceSwitcher: FC = () => {
  const availability = useInstanceAvailability();
  const errors = useLinkedNowErrors();
  const current = availability.listed.find((instance) => instance.current);

  if (availability.listed.length < 2 || !current) return null;

  const open = async (url: string) => {
    if (!(await switchInstance(url))) availability.retry();
  };

  return (
    <MenuTrigger
      onOpenChange={(opened) => {
        if (opened) availability.retry();
      }}
    >
      <Button className="instance-switcher" aria-label={`Instance: ${current.name}. Switch`}>
        <InstanceBadge {...current} />
        <span className="instance-switcher-name">{current.name}</span>
        <ChevronsUpDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Instances"
        className="run-actions-popover instance-popover"
        placement="bottom start"
      >
        <Menu
          className="run-actions-menu instance-menu"
          aria-label="Instances"
          selectionMode="single"
          selectedKeys={[current.url]}
          onSelectionChange={(keys) => {
            const [url] = [...keys];

            if (typeof url === 'string' && url !== current.url) void open(url);
          }}
        >
          {availability.listed.map((instance) => (
            <InstanceOption
              key={instance.url}
              instance={instance}
              availability={availability}
              error={errors.get(instance.url)}
            />
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
