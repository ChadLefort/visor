import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { toast } from '@visor/ui/toasts/toast';
import { ChevronsUpDown, Loader2 } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import {
  switchInstance,
  useInstanceAvailability,
  useLinkedNowActivity,
  useLinkedNowErrors,
  useSwitchingInstance,
} from './useInstances';
import type { InstanceActivity, InstanceChoice } from './useInstances';

import './assets/instances.css';

type Availability = ReturnType<typeof useInstanceAvailability>;

// One that answers but couldn't say what it has on shows the same red as one that's offline,
// without the word, since it can still be opened.
const statusOf = (instance: InstanceChoice, availability: Availability, error?: string) => {
  if (availability.checking && !instance.current && !instance.local) return 'checking';

  if (availability.instances.some((item) => item.url === instance.url)) {
    return error ? 'problem' : 'online';
  }

  if (availability.unavailable.some((item) => item.url === instance.url)) return 'offline';

  return 'checking';
};

const STATUS = { online: 'Online', offline: 'Offline', checking: 'Checking', problem: 'Problem' };

const activitySummary = (activity?: InstanceActivity) => {
  if (!activity) return undefined;

  const parts: string[] = [];

  if (activity.needs > 0) {
    parts.push(`${activity.needs} ${activity.needs === 1 ? 'needs' : 'need'} you`);
  }

  if (activity.working > 0) parts.push(`${activity.working} working`);

  return parts.length ? parts.join(' · ') : undefined;
};

type InstanceOptionProps = {
  instance: InstanceChoice;
  availability: Availability;
  error?: string;
  activity?: InstanceActivity;
};

// The reason is for those who look for it, on the dot and to a screen reader, so the row stays one
// short line.
const InstanceOption: FC<InstanceOptionProps> = ({ instance, availability, error, activity }) => {
  const status = statusOf(instance, availability, error);
  const summary = status === 'online' ? activitySummary(activity) : undefined;
  const base = status === 'problem' ? `problem: ${error}` : STATUS[status];
  const said = summary ? `${base}, ${summary}` : base;

  return (
    <MenuItem id={instance.url} textValue={instance.name} aria-label={`${instance.name}, ${said}`}>
      <InstanceBadge {...instance} />
      <Text slot="label">
        {instance.name}
        {instance.local && <span className="instance-local"> (This system)</span>}
      </Text>
      <span className="instance-availability" aria-hidden="true">
        {summary && (
          <span className="instance-activity" data-needs={activity?.needs ? '' : undefined}>
            {summary}
          </span>
        )}
        <span
          className="instance-status"
          data-state={status}
          title={status === 'problem' ? `Problem: ${error}` : STATUS[status]}
        />
        {status === 'offline' && <span>Offline</span>}
      </span>
    </MenuItem>
  );
};

export const InstanceSwitcher: FC = () => {
  const availability = useInstanceAvailability();
  const errors = useLinkedNowErrors();
  const activities = useLinkedNowActivity();
  const switching = useSwitchingInstance();
  const current = availability.listed.find((instance) => instance.current);

  if (availability.listed.length < 2 || !current) return null;

  const open = async (url: string) => {
    const target = availability.listed.find((instance) => instance.url === url);

    if (!(await switchInstance(url, undefined, target?.name))) {
      availability.retry();

      if (target) toast.warning(`${target.name} isn't answering.`);
    }
  };

  return (
    <MenuTrigger
      onOpenChange={(opened) => {
        if (opened) availability.retry();
      }}
    >
      <Button
        className="instance-switcher"
        aria-label={`Instance: ${current.name}. Switch`}
        aria-busy={Boolean(switching)}
        data-switching={switching ? '' : undefined}
      >
        <InstanceBadge {...current} />
        <span className="instance-switcher-name">{current.name}</span>
        {switching ? (
          <Loader2 size={14} className="instance-switcher-spin" aria-hidden="true" />
        ) : (
          <ChevronsUpDown size={14} aria-hidden="true" />
        )}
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
            if (keys === 'all') return;

            const [url] = keys;

            if (typeof url === 'string' && url !== current.url) void open(url);
          }}
        >
          {availability.listed.map((instance) => (
            <InstanceOption
              key={instance.url}
              instance={instance}
              availability={availability}
              error={errors.get(instance.url)}
              activity={activities.get(instance.url)}
            />
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
