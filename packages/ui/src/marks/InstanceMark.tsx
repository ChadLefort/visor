import type { Instance } from '@visor/shared/link/instances';
import type { FC } from 'react';

import { InstanceBadge } from './InstanceBadge';

import './assets/instances.css';

type InstanceMarkProps = Pick<Instance, 'name' | 'color' | 'icon'> & {
  label?: string;
};

export const InstanceMark: FC<InstanceMarkProps> = ({ label, ...instance }) => (
  <span
    className="instance-mark"
    role="img"
    aria-label={label ?? `On ${instance.name}`}
    title={instance.name}
  >
    <InstanceBadge name={instance.name} color={instance.color} icon={instance.icon} />
  </span>
);

type InstanceNameProps = Pick<Instance, 'name' | 'color' | 'icon'>;

export const InstanceName: FC<InstanceNameProps> = (instance) => (
  <span className="instance-name">
    <InstanceBadge {...instance} />
    <span>{instance.name}</span>
  </span>
);
