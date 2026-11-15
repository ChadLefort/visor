import { FRAME_LIGHT_STEPS, type FrameEntity } from '@visor/shared/frame';
import { bulbColor, shade, whitesFor } from '@visor/shared/frame-lights';

import { useFrame } from '../data/store';
import { Icon } from '../ui/Icon';
import { dragLevel, tapLevel } from './brightness';
import { DetailHeader } from './DetailHeader';
import { stateText, tint } from './entity';
import { StepButtons, StepMarks } from './LevelSteps';
import { useBrightness } from './useBrightness';
import { useHomeCall } from './useHomeCall';

/** An on and off switch, for a light's screen and the small toggle cards. */
export const Switch = ({
  on,
  label,
  disabled,
  onToggle,
}: {
  on: boolean;
  label?: string;
  disabled?: boolean;
  onToggle: () => void;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    className={on ? 'switch is-on' : 'switch'}
    onClick={onToggle}
  >
    <span className="switch-thumb" />
  </button>
);

const Neighbour = ({ entity }: { entity: FrameEntity }) => {
  const { state, toggle } = useHomeCall(entity);
  const on = state === 'on';
  const color = on ? bulbColor(entity) : undefined;

  return (
    <div className="neighbour">
      <span
        className="tile-icon is-small"
        style={color ? { color, background: tint(color, 0.14) } : undefined}
      >
        <Icon name="bulb" size={22} />
      </span>
      <span className="neighbour-name">{entity.name}</span>
      <span className="tile-state">{stateText({ ...entity, state })}</span>
      <Switch on={on} label={entity.name} onToggle={toggle} />
    </div>
  );
};

/** How far up the tall bar a finger at `y` is, in px from its bottom edge, and the bar's height. */
const along = (bar: HTMLElement, y: number) => {
  const { top, height } = bar.getBoundingClientRect();

  return { at: top + height - y, length: height };
};

/**
 * The tall brightness bar, its quick steps marked on it. A tap near a mark sets that step, a drag
 * sets the level under the finger, snapping to a step it passes close to, and the fill follows;
 * the range input under it is the same control for a keyboard or a screen reader.
 */
export const LevelBar = ({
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
    className="level"
    onPointerDown={(event) => {
      const { at, length } = along(event.currentTarget, event.clientY);

      event.currentTarget.setPointerCapture(event.pointerId);
      onMove(tapLevel(at, length, steps));
    }}
    onPointerMove={(event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;

      const { at, length } = along(event.currentTarget, event.clientY);

      onMove(dragLevel(tapLevel(at, length, []), steps));
    }}
    onPointerUp={onRelease}
    onPointerCancel={onRelease}
  >
    <div
      className="level-fill"
      style={{ transform: `scaleY(${level / 100})`, background: color }}
    />
    <StepMarks steps={steps} axis="y" />
    {/* On the light's color once the fill reaches it, in a dark shade of that color. */}
    <div className="level-text" style={level >= 15 ? { color: shade(color, 0.25) } : undefined}>
      {level}%
    </div>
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

const Whites = ({
  entity,
  color,
  onPick,
}: {
  entity: FrameEntity;
  color: string;
  onPick: (kelvin: number) => void;
}) => {
  const whites = whitesFor(entity);

  if (!whites.length) return null;

  return (
    <section aria-labelledby="light-color" className="detail-section">
      <h2 id="light-color">Color</h2>
      <div className="whites">
        {whites.map((white) => (
          <button
            key={white.kelvin}
            type="button"
            className="white"
            aria-pressed={color === white.color}
            onClick={() => onPick(white.kelvin)}
          >
            <span className="white-swatch" style={{ background: white.color }} />
            {white.label}
          </button>
        ))}
      </div>
    </section>
  );
};

const Presets = ({
  level,
  steps,
  onPick,
}: {
  level: number;
  steps: readonly number[];
  onPick: (value: number) => void;
}) => (
  <section aria-labelledby="light-presets" className="detail-section">
    <h2 id="light-presets">Brightness</h2>
    <StepButtons steps={steps} level={level} onPick={onPick} />
  </section>
);

/** One light: on and off, brightness on a tall slider and presets, its whites, and its room's lights. */
export const LightDetail = ({
  entity,
  steps = FRAME_LIGHT_STEPS,
  onBack,
}: {
  entity: FrameEntity;
  /** The quick brightness steps of the card that opened it. */
  steps?: readonly number[];
  onBack: () => void;
}) => {
  const home = useFrame('home');
  const { on, level, send, brightness, power, onMove, onRelease } = useBrightness(entity);
  const color = bulbColor(entity);
  const area = home?.areas.find(({ id }) => id === entity.area);

  const neighbours = (home?.entities ?? []).filter(
    (other) =>
      other.kind === 'light' &&
      other.id !== entity.id &&
      other.area !== undefined &&
      other.area === entity.area,
  );

  return (
    <div className="detail">
      <DetailHeader title={entity.name} subtitle={area?.name} onBack={onBack}>
        <span className="detail-switch-label">{on ? 'On' : 'Off'}</span>
        <Switch on={on} label={`${entity.name} power`} onToggle={power} />
      </DetailHeader>
      <div className="detail-body">
        <LevelBar level={level} color={color} steps={steps} onMove={onMove} onRelease={onRelease} />
        <div className="detail-side">
          <Whites
            entity={entity}
            color={color}
            onPick={(kelvin) =>
              void send(
                { entity: entity.id, service: 'turn_on', data: { colorTemp: kelvin } },
                'on',
              )
            }
          />
          <Presets level={on ? level : 0} steps={steps} onPick={brightness} />
          {neighbours.length > 0 && (
            <section aria-labelledby="light-also" className="detail-section">
              <h2 id="light-also">Also in {area?.name ?? 'this room'}</h2>
              {neighbours.map((other) => (
                <Neighbour key={other.id} entity={other} />
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
