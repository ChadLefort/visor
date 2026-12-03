import { badgeInk } from '@visor/shared/appearance/themes';
import { instanceColor } from '@visor/shared/link/instances';
import type { Instance } from '@visor/shared/link/instances';
import type { FC } from 'react';

import { InstanceGlyph } from './instance-icons';

import './assets/instances.css';

type InstanceBadgeProps = Pick<Instance, 'name' | 'color' | 'icon'>;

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
        Array.from(instance.name)[0]?.toUpperCase()
      )}
    </span>
  );
};
