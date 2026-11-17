import { FRAME_ICONS, type FrameIconName } from '@visor/shared/frame-icons';

import { drawGlyph } from './draw-glyph';
import { Glyph } from './Glyph';
import { Icon, type IconName } from './Icon';

/**
 * An icon the owner picked for a tab or card in Settings, from the shared set, drawn as `Icon`
 * draws the frame's own. Its code loads with the dashboard, never with the photos.
 */
export const OwnerIcon = ({ name, size = 24 }: { name: FrameIconName; size?: number }) => (
  <Glyph size={size}>{drawGlyph(FRAME_ICONS[name].node)}</Glyph>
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
