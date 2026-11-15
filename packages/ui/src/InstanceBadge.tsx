import { badgeInk } from '@visor/shared/appearance/themes';
import { type Instance, instanceColor } from '@visor/shared/instances';
import type { FC } from 'react';

import { InstanceGlyph } from './instance-icons';

import './assets/instances.css';

type InstanceBadgeProps = Pick<Instance, 'name' | 'color' | 'icon'>;

/** The instance's icon, or its first letter, on its color, like a workspace icon. */
export const InstanceBadge: FC<InstanceBadgeProps> = (instance) => {
  const color = instanceColor(instance);

  return (
    <span
      className="instance-badge"
      style={{ background: color, color: badgeInk(color) }}
      aria-hidden="true"
    >
      {instance.icon ? (
        <InstanceGlyph icon={instance.icon} />
      ) : (
        [...instance.name][0]?.toUpperCase()
      )}
    </span>
  );
};
