import { shade } from '@visor/shared/frame/frame-lights';
import type { PointerEvent } from 'react';

import { dragLevel, tapLevel } from './brightness';
import { StepMarks } from './LevelSteps';

type Axis = 'x' | 'y';

const along = (event: PointerEvent<HTMLElement>, axis: Axis) => {
  const { left, bottom, width, height } = event.currentTarget.getBoundingClientRect();

  return axis === 'x'
    ? { at: event.clientX - left, length: width }
    : { at: bottom - event.clientY, length: height };
};

export const LevelTrack = ({
  axis,
  level,
  color,
  steps,
  onMove,
  onRelease,
}: {
  axis: Axis;
  level: number;
  color: string;
  steps: readonly number[];
  onMove: (value: number) => void;
  onRelease: () => void;
}) => (
  <div
    className={axis === 'x' ? 'light-track card-control' : 'level'}
    onPointerDown={(event) => {
      const { at, length } = along(event, axis);

      event.currentTarget.setPointerCapture(event.pointerId);
      onMove(tapLevel(at, length, steps));
    }}
    onPointerMove={(event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;

      const { at, length } = along(event, axis);

      onMove(dragLevel(tapLevel(at, length, []), steps));
    }}
    onPointerUp={onRelease}
    onPointerCancel={onRelease}
  >
    {axis === 'x' ? (
      <span className="light-track-bar">
        <span
          className="light-track-fill"
          style={{ transform: `scaleX(${level / 100})`, background: color }}
        />
        <StepMarks steps={steps} axis="x" />
      </span>
    ) : (
      <>
        <div
          className="level-fill"
          style={{ transform: `scaleY(${level / 100})`, background: color }}
        />
        <StepMarks steps={steps} axis="y" />
        <div className="level-text" style={level >= 15 ? { color: shade(color, 0.25) } : undefined}>
          {level}%
        </div>
      </>
    )}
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
