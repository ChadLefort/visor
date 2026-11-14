import type { FrameEntity } from '@visor/shared/frame';
import { type CardSize, stepButtons } from '@visor/shared/frame-cards';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { bulbColor } from '@visor/shared/frame-lights';

import type { View } from '../active/view';
import { dragLevel, tapLevel } from '../home/brightness';
import { tint, unavailable } from '../home/entity';
import { StepButtons, StepMarks } from '../home/LevelSteps';
import { CardHead } from '../home/SmallCards';
import { useBrightness } from '../home/useBrightness';
import { CardIcon } from '../ui/OwnerIcon';

/** How far along the track a finger at `x` is, in px from its left edge, and the track's width. */
const along = (track: HTMLElement, x: number) => {
  const { left, width } = track.getBoundingClientRect();

  return { at: x - left, length: width };
};

/**
 * The brightness track across the card, its quick steps marked: 22 px thick in a 48 px touch area
 * that holds the finger once it lands, so a drag never swipes the tabs. A tap near a mark sets that
 * step; a drag sets the level under the finger, snapping to a step it passes close to. The range
 * input under it is the same control for a keyboard or a screen reader.
 */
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

/**
 * A small dimmable light: the small cards' header, its icon flipping it and its chevron opening its
 * screen, the level at the right; a track across the card sets the brightness, at most every
 * 250 ms and once on release; from three rows high and four wide, its quick steps as buttons.
 */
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
  /** The card's quick brightness steps. */
  steps: readonly number[];
  tab: string;
  onView: (view: View) => void;
}) => {
  const { on, level, brightness, power, onMove, onRelease } = useBrightness(entity);
  const color = bulbColor(entity);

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
