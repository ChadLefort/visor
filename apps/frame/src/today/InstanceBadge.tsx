import type { FrameInstance } from '@visor/frame-shared/wire/frame';

import { Icon } from '../ui/Icon';

import './details.css';

export const InstanceBadge = ({
  instance,
  small = false,
}: {
  instance: FrameInstance;
  small?: boolean;
}) => (
  <span
    className={small ? 'chat-badge is-small' : 'chat-badge'}
    style={{ background: instance.color, color: instance.ink }}
    aria-hidden="true"
  >
    {instance.icon ? (
      <Icon name={instance.icon} size={small ? 14 : 22} />
    ) : (
      Array.from(instance.name)[0]?.toUpperCase()
    )}
  </span>
);
