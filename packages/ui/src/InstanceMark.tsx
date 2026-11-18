import { type Instance, instanceShortName } from '@visor/shared/instances';
import type { FC } from 'react';

import { InstanceBadge } from './InstanceBadge';

import './assets/instances.css';

type InstanceMarkProps = Pick<Instance, 'name' | 'color' | 'icon' | 'shortName'> & {
  /** What a screen reader hears, "On" and its name unless the words around it say otherwise. */
  label?: string;
  /** Just the badge, for sidebar rows, where the full name stays its tooltip. */
  iconOnly?: boolean;
};

/**
 * Another instance in a tight row: its badge, then its short name, so two instances with the same
 * badge still read apart. Its full name is its tooltip.
 */
export const InstanceMark: FC<InstanceMarkProps> = ({ label, iconOnly, ...instance }) => (
  <span
    className="instance-mark"
    role="img"
    aria-label={label ?? `On ${instance.name}`}
    title={instance.name}
  >
    <InstanceBadge name={instance.name} color={instance.color} icon={instance.icon} />
    {!iconOnly && <span className="mono">{instanceShortName(instance)}</span>}
  </span>
);

type InstanceNameProps = Pick<Instance, 'name' | 'color' | 'icon'>;

/** Another instance where there's room: its badge, then its full name. */
export const InstanceName: FC<InstanceNameProps> = (instance) => (
  <span className="instance-name">
    <InstanceBadge {...instance} />
    <span>{instance.name}</span>
  </span>
);
