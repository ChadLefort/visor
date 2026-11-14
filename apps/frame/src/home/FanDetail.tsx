import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';

import { useFrame } from '../data/store';
import { Icon } from '../ui/Icon';
import { Choices } from './Choices';
import { DetailHeader } from './DetailHeader';
import { fanSpeedAt, fanSpeeds, fanStatus } from './devices';
import { unavailable } from './entity';
import { Switch } from './LightDetail';
import { useHeld } from './useHeld';
import { useHomeCall } from './useHomeCall';

import './devices.css';

// The side's width beside the fan, for laying out its choices.
const SIDE_WIDTH = 808;

const DIRECTIONS = { forward: 'Forward, summer', reverse: 'Reverse, winter' } as const;

/** Off, then each speed, the one it runs at marked. */
const Speeds = ({
  entity,
  at,
  onPick,
}: {
  entity: FrameEntity;
  at: number | undefined;
  onPick: (percent: number) => void;
}) => {
  const speeds = fanSpeeds(entity);

  if (!speeds.length) return null;

  const choices = [{ percent: 0, label: 'Off' }, ...speeds];
  const current = at === undefined ? 0 : (speeds[at]?.percent ?? 0);

  return (
    <section aria-labelledby="fan-speed" className="detail-section">
      <h2 id="fan-speed">Speed</h2>
      <div className="segments is-stretch" role="group" aria-labelledby="fan-speed">
        {choices.map(({ percent, label }) => (
          <button
            key={percent}
            type="button"
            className={percent === current ? 'segment is-on' : 'segment'}
            aria-pressed={percent === current}
            onClick={() => onPick(percent)}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
};

/** Beside the fan: its swing, which way it turns and its presets, each when it reports them. */
const FanSettings = ({
  entity,
  send,
}: {
  entity: FrameEntity;
  send: (call: FrameHomeCall) => Promise<boolean>;
}) => {
  const swing = useHeld(entity.oscillating);

  const oscillate = (value: boolean) => {
    const settle = swing.hold(value);

    void send({ entity: entity.id, service: 'oscillate', data: { oscillating: value } }).then(
      settle,
    );
  };

  return (
    <div className="detail-side">
      {swing.value !== undefined && (
        <div className="fan-row">
          <Icon name="repeat" size={26} />
          <span className="fan-row-name">Oscillate</span>
          <Switch on={swing.value} label="Oscillate" onToggle={() => oscillate(!swing.value)} />
        </div>
      )}
      {entity.direction && (
        <Choices
          id="fan-direction"
          title="Direction"
          width={SIDE_WIDTH}
          options={Object.keys(DIRECTIONS)}
          current={entity.direction}
          labelOf={(option) => (option === 'reverse' ? DIRECTIONS.reverse : DIRECTIONS.forward)}
          onPick={(mode) =>
            void send({ entity: entity.id, service: 'set_direction', data: { mode } })
          }
        />
      )}
      <Choices
        id="fan-preset"
        title="Preset"
        width={SIDE_WIDTH}
        options={entity.presets}
        current={entity.preset}
        onPick={(mode) =>
          void send({ entity: entity.id, service: 'set_preset_mode', data: { mode } })
        }
      />
    </div>
  );
};

/**
 * A fan: on and off, and only what it reports beside that: its speeds, its swing, which way it
 * turns and its presets. A plain fan is just its switch.
 */
export const FanDetail = ({ entity, onBack }: { entity: FrameEntity; onBack: () => void }) => {
  const home = useFrame('home');
  const { state, send, toggle } = useHomeCall(entity);
  const speed = useHeld(entity.percentage);
  const area = home?.areas.find(({ id }) => id === entity.area);
  const on = state === 'on';
  const percent = on ? speed.value : 0;
  const at = fanSpeedAt(entity, percent);
  const speeds = fanSpeeds(entity);

  const setSpeed = (value: number) => {
    if (value === 0) {
      void send({ entity: entity.id, service: 'turn_off' }, 'off');

      return;
    }

    const settle = speed.hold(value);

    void send(
      { entity: entity.id, service: 'set_percentage', data: { percentage: value } },
      'on',
    ).then(settle);
  };

  const big = !on ? 'Off' : speeds.length && percent ? `${Math.round(percent)}%` : 'On';

  return (
    <div className="detail">
      <DetailHeader
        title={entity.name}
        subtitle={[area?.name, fanStatus(entity, on, percent)].filter(Boolean).join(', ')}
        onBack={onBack}
      >
        <span className="detail-switch-label">{on ? 'On' : 'Off'}</span>
        <Switch
          on={on}
          label={`${entity.name} power`}
          disabled={unavailable(entity)}
          onToggle={toggle}
        />
      </DetailHeader>
      <div className="detail-body">
        <div className="fan-main">
          <div className={on ? 'fan-ring is-on' : 'fan-ring'}>
            <Icon name="fan" size={150} strokeWidth={1.4} />
            <span className="fan-level">{big}</span>
          </div>
          <Speeds entity={entity} at={at} onPick={setSpeed} />
        </div>
        <FanSettings entity={entity} send={send} />
      </div>
    </div>
  );
};
