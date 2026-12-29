import { bulbColor, whitesFor } from '@visor/frame-shared/devices/lights';
import { FRAME_LIGHT_STEPS } from '@visor/frame-shared/wire/frame';
import type { FrameEntity } from '@visor/frame-shared/wire/frame';

import { useFrame } from '../data/store';
import { rgba } from '../theme/derived';
import { Icon } from '../ui/Icon';
import { DetailHeader } from './DetailHeader';
import { stateText } from './entity';
import { StepButtons } from './LevelSteps';
import { LevelTrack } from './LevelTrack';
import { useAreaName } from './useAreaName';
import { useBrightness } from './useBrightness';
import { useHomeCall } from './useHomeCall';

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
        style={color ? { color, background: rgba(color, 0.14) } : undefined}
      >
        <Icon name="bulb" size={22} />
      </span>
      <span className="neighbour-name">{entity.name}</span>
      <span className="tile-state">{stateText({ ...entity, state })}</span>
      <Switch on={on} label={entity.name} onToggle={toggle} />
    </div>
  );
};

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

export const LightDetail = ({
  entity,
  steps = FRAME_LIGHT_STEPS,
  onBack,
}: {
  entity: FrameEntity;
  steps?: readonly number[];
  onBack: () => void;
}) => {
  const home = useFrame('home');
  const { on, level, color, send, brightness, power, onMove, onRelease } = useBrightness(entity);
  const area = useAreaName(entity.area);

  const neighbours = (home?.entities ?? []).filter(
    (other) =>
      other.kind === 'light' &&
      other.id !== entity.id &&
      other.area !== undefined &&
      other.area === entity.area,
  );

  return (
    <div className="detail">
      <DetailHeader title={entity.name} subtitle={area} onBack={onBack}>
        <span className="detail-switch-label">{on ? 'On' : 'Off'}</span>
        <Switch on={on} label={`${entity.name} power`} onToggle={power} />
      </DetailHeader>
      <div className="detail-body">
        <LevelTrack
          axis="y"
          level={level}
          color={color}
          steps={steps}
          onMove={onMove}
          onRelease={onRelease}
        />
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
              <h2 id="light-also">Also in {area ?? 'this room'}</h2>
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
