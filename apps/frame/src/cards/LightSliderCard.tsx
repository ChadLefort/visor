import type { FrameEntity } from '@visor/shared/frame/frame';
import { stepButtons } from '@visor/shared/frame/frame-cards';
import type { CardSize } from '@visor/shared/frame/frame-cards';
import type { FrameIconName } from '@visor/shared/frame/frame-icons';

import type { View } from '../active/view';
import { dragLevel, tapLevel } from '../home/brightness';
import { tint, unavailable } from '../home/entity';
import { StepButtons, StepMarks } from '../home/LevelSteps';
import { CardHead } from '../home/SmallCards';
import { useBrightness } from '../home/useBrightness';
import { CardIcon } from '../ui/OwnerIcon';

const along = (track: HTMLElement, x: number) => {
  const { left, width } = track.getBoundingClientRect();

  return { at: x - left, length: width };
};

const Track = ({
  level,
  color,
  steps,
  onMove,
  onRelease,
}: {
  level: number;
  color: string;
  steps: readonly number[];
  onMove: (value: number) => void;
  onRelease: () => void;
}) => (
  <div
    className="light-track card-control"
    onPointerDown={(event) => {
      const { at, length } = along(event.currentTarget, event.clientX);

      event.currentTarget.setPointerCapture(event.pointerId);
      onMove(tapLevel(at, length, steps));
    }}
    onPointerMove={(event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;

      const { at, length } = along(event.currentTarget, event.clientX);

      onMove(dragLevel(tapLevel(at, length, []), steps));
    }}
    onPointerUp={onRelease}
    onPointerCancel={onRelease}
  >
    <span className="light-track-bar">
      <span
        className="light-track-fill"
        style={{ transform: `scaleX(${level / 100})`, background: color }}
      />
      <StepMarks steps={steps} axis="x" />
    </span>
    <input
      type="range"
      min={0}
      max={100}
      step={1}
      value={level}
      aria-label="Brightness"
      className="level-input"
      onChange={(event) => onMove(Number(event.currentTarget.value))}
      onKeyUp={onRelease}
      onBlur={onRelease}
    />
  </div>
);

export const LightSliderCard = ({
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
  steps: readonly number[];
  tab: string;
  onView: (view: View) => void;
}) => {
  const { on, level, color, brightness, power, onMove, onRelease } = useBrightness(entity);

  return (
    <div className={on ? 'tile light-slider is-on' : 'tile light-slider'}>
      <CardHead
        glyph={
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
        }
        name={entity.name}
        status={on ? `${level}%` : 'Off'}
        onDetail={() => onView({ tab, detail: { kind: 'light', id: entity.id, steps } })}
      />
      <Track level={level} color={color} steps={steps} onMove={onMove} onRelease={onRelease} />
      {stepButtons(size) && <StepButtons steps={steps} level={level} onPick={brightness} />}
    </div>
  );
};
