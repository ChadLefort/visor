import { FRAME_ICONS, type FrameIconName } from '@visor/shared/frame-icons';
import { createElement } from 'react';

import { Icon, type IconName } from './Icon';

/**
 * An icon the owner picked for a tab or card in Settings, from the shared set, drawn as `Icon`
 * draws the frame's own. Its code loads with the dashboard, never with the photos.
 */
export const OwnerIcon = ({ name, size = 24 }: { name: FrameIconName; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    style={{ width: `calc(${size}px * var(--scale))`, height: `calc(${size}px * var(--scale))` }}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {FRAME_ICONS[name].node.map(([tag, attributes], index) =>
      // The shapes are fixed and never reorder, so their place is their key.
      createElement(tag, { key: index, ...attributes }),
    )}
  </svg>
);

/** A card's icon: the owner's pick when there is one, else the frame's own for its kind. */
export const CardIcon = ({
  owner,
  name,
  size,
}: {
  owner: FrameIconName | undefined;
  name: IconName;
  size?: number;
}) => (owner ? <OwnerIcon name={owner} size={size} /> : <Icon name={name} size={size} />);
