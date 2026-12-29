import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import type { CardSize } from '@visor/frame-shared/layout/cards';
import type { FrameEntity } from '@visor/frame-shared/wire/frame';

import type { View } from '../active/view';
import { unavailable } from '../home/entity';
import { rgba } from '../theme/derived';
import { CardIcon } from '../ui/OwnerIcon';

export type LightCardProps = {
  entity: FrameEntity;
  icon?: FrameIconName;
  size: CardSize;
  steps: readonly number[];
  tab: string;
  onView: (view: View) => void;
};

export const LightPowerButton = ({
  entity,
  icon,
  on,
  color,
  onPower,
}: {
  entity: FrameEntity;
  icon?: FrameIconName;
  on: boolean;
  color: string;
  onPower: () => void;
}) => (
  <button
    type="button"
    className="tile-icon"
    aria-pressed={on}
    aria-label={`${entity.name} power`}
    disabled={unavailable(entity)}
    style={on ? { color, background: rgba(color, 0.14) } : undefined}
    onClick={onPower}
  >
    <CardIcon owner={icon} name="bulb" />
  </button>
);
