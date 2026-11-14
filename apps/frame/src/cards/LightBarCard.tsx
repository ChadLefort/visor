import type { FrameEntity } from '@visor/shared/frame';
import { type CardSize, stepButtons } from '@visor/shared/frame-cards';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { bulbColor } from '@visor/shared/frame-lights';

import type { View } from '../active/view';
import { tint, unavailable } from '../home/entity';
import { StepButtons } from '../home/LevelSteps';
import { LevelBar } from '../home/LightDetail';
import { useBrightness } from '../home/useBrightness';
import { CardIcon } from '../ui/OwnerIcon';

/**
 * A tall light: its name and level beside the brightness bar, which a finger drags, or over it in a
 * narrow card; its quick steps as buttons under them once the card is four wide.
 */
export const LightBarCard = ({
  entity,
  icon,
  size,
  steps,
  tab,
  onView,
}: {
  entity: FrameEntity;
  icon?: FrameIconName;
  size: CardSize;
  /** The card's quick brightness steps. */
  steps: readonly number[];
  tab: string;
  onView: (view: View) => void;
}) => {
  const { on, level, brightness, power, onMove, onRelease } = useBrightness(entity);
  const color = bulbColor(entity);

  return (
    <div className={on ? 'tile light-card is-on' : 'tile light-card'}>
      <div className="light-card-main">
        <div className="light-card-side">
          <button
            type="button"
            className="tile-icon"
            aria-pressed={on}
            aria-label={`${entity.name} power`}
            disabled={unavailable(entity)}
            style={on ? { color, background: tint(color, 0.14) } : undefined}
            onClick={power}
          >
            <CardIcon owner={icon} name="bulb" />
          </button>
          <button
            type="button"
            className="tile-link"
            onClick={() => onView({ tab, detail: { kind: 'light', id: entity.id, steps } })}
          >
            <span className="tile-name">{entity.name}</span>
            <span className="tile-state">{on ? `${level}%` : 'Off'}</span>
          </button>
        </div>
        <LevelBar level={level} color={color} steps={steps} onMove={onMove} onRelease={onRelease} />
      </div>
      {stepButtons(size) && <StepButtons steps={steps} level={level} onPick={brightness} />}
    </div>
  );
};
