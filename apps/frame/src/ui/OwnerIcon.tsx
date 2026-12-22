import { FRAME_ICONS } from '@visor/frame-shared/icons/icons';
import type { FrameIconName } from '@visor/frame-shared/icons/icons';

import { drawGlyph } from './draw-glyph';
import { Glyph } from './Glyph';
import { Icon } from './Icon';
import type { IconName } from './Icon';

/**
 * An icon the owner picked for a tab or card in Settings, from the shared set, drawn as `Icon`
 * draws the frame's own. Its code loads with the dashboard, never with the photos.
 */
export const OwnerIcon = ({ name, size = 24 }: { name: FrameIconName; size?: number }) => (
  <Glyph size={size}>{drawGlyph(FRAME_ICONS[name].node)}</Glyph>
);

export const CardIcon = ({
  owner,
  name,
  size,
}: {
  owner: FrameIconName | undefined;
  name: IconName;
  size?: number;
}) => (owner ? <OwnerIcon name={owner} size={size} /> : <Icon name={name} size={size} />);
