import { stepButtons } from '@visor/frame-shared/layout/cards';

import { StepButtons } from '../home/LevelSteps';
import { LevelTrack } from '../home/LevelTrack';
import { useBrightness } from '../home/useBrightness';
import { LightPowerButton } from './LightPowerButton';
import type { LightCardProps } from './LightPowerButton';

export const LightBarCard = ({ entity, icon, size, steps, tab, onView }: LightCardProps) => {
  const { on, level, color, brightness, power, onMove, onRelease } = useBrightness(entity);

  return (
    <div className={on ? 'tile light-card is-on' : 'tile light-card'}>
      <div className="light-card-main">
        <div className="light-card-side">
          <LightPowerButton entity={entity} icon={icon} on={on} color={color} onPower={power} />
          <button
            type="button"
            className="tile-link"
            onClick={() => onView({ tab, detail: { kind: 'light', id: entity.id, steps } })}
          >
            <span className="tile-name">{entity.name}</span>
            <span className="tile-state">{on ? `${level}%` : 'Off'}</span>
          </button>
        </div>
        <LevelTrack
          axis="y"
          level={level}
          color={color}
          steps={steps}
          onMove={onMove}
          onRelease={onRelease}
        />
      </div>
      {stepButtons(size) && <StepButtons steps={steps} level={level} onPick={brightness} />}
    </div>
  );
};
