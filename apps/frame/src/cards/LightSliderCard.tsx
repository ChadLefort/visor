import { stepButtons } from '@visor/frame-shared/layout/cards';

import { StepButtons } from '../home/LevelSteps';
import { LevelTrack } from '../home/LevelTrack';
import { CardHead } from '../home/SmallCards';
import { useBrightness } from '../home/useBrightness';
import { LightPowerButton } from './LightPowerButton';
import type { LightCardProps } from './LightPowerButton';

export const LightSliderCard = ({ entity, icon, size, steps, tab, onView }: LightCardProps) => {
  const { on, level, color, brightness, power, onMove, onRelease } = useBrightness(entity);

  return (
    <div className={on ? 'tile light-slider is-on' : 'tile light-slider'}>
      <CardHead
        glyph={
          <LightPowerButton entity={entity} icon={icon} on={on} color={color} onPower={power} />
        }
        name={entity.name}
        status={on ? `${level}%` : 'Off'}
        onDetail={() => onView({ tab, detail: { kind: 'light', id: entity.id, steps } })}
      />
      <LevelTrack
        axis="x"
        level={level}
        color={color}
        steps={steps}
        onMove={onMove}
        onRelease={onRelease}
      />
      {stepButtons(size) && <StepButtons steps={steps} level={level} onPick={brightness} />}
    </div>
  );
};
