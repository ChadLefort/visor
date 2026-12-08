import type { FrameEntity } from '@visor/shared/frame/frame';
import type { CardSize } from '@visor/shared/frame/frame-cards';
import type { FrameIconName } from '@visor/shared/frame/frame-icons';

import type { View } from '../active/view';
import { tint, unavailable } from '../home/entity';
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
    style={on ? { color, background: tint(color, 0.14) } : undefined}
    onClick={onPower}
  >
    <CardIcon owner={icon} name="bulb" />
  </button>
);
