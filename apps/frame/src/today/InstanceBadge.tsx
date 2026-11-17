import type { FrameInstance } from '@visor/shared/frame';

import { Icon } from '../ui/Icon';

import './details.css';

/**
 * A linked instance's mark, as the app's badge: its icon, or its name's first letter, on its
 * color. Small beside a row's words and the instance's name; larger beside a report or a chat's
 * title.
 */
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
      [...instance.name][0]?.toUpperCase()
    )}
  </span>
);
