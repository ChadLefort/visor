import { luminance, ONE_DARK } from '@visor/shared/appearance/themes';
import { type Instance, instanceColor } from '@visor/shared/instances';
import type { FC } from 'react';

import { InstanceGlyph } from './instance-icons';

import './assets/instances.css';

// Dark text on a light badge, white on a dark one, whatever the theme.
const textOn = (hex: string) => (luminance(hex) > 0.18 ? ONE_DARK.bg : '#ffffff');

type InstanceBadgeProps = Pick<Instance, 'name' | 'color' | 'icon'>;

/** The instance's icon, or its first letter, on its color, like a workspace icon. */
export const InstanceBadge: FC<InstanceBadgeProps> = (instance) => {
  const color = instanceColor(instance);

  return (
    <span
      className="instance-badge"
      style={{ background: color, color: textOn(color) }}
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
