import type { FrameEntity, FrameHomeCall } from '@visor/frame-shared/wire/frame';

import { Icon } from '../ui/Icon';
import { Choices } from './Choices';
import { DetailHeader } from './DetailHeader';
import { fanSpeedAt, fanStatus } from './devices';
import { unavailable } from './entity';
import { fanSpeeds } from './fans';
import { Switch } from './LightDetail';
import { useAreaName } from './useAreaName';
import { useHeld } from './useHeld';
import { useHomeCall } from './useHomeCall';

import './devices.css';

const SPEEDS_WIDTH = 360;
const SIDE_WIDTH = 808;

const DIRECTIONS = { forward: 'Forward, summer', reverse: 'Reverse, winter' } as const;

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

export const FanDetail = ({ entity, onBack }: { entity: FrameEntity; onBack: () => void }) => {
  const { state, send, toggle } = useHomeCall(entity);
  const speed = useHeld(entity.percentage);
  const area = useAreaName(entity.area);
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
        subtitle={[area, fanStatus(entity, on, percent)].filter(Boolean).join(', ')}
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
          <Choices
            id="fan-speed"
            title="Speed"
            width={SPEEDS_WIDTH}
            options={['0', ...speeds.map((step) => String(step.percent))]}
            current={String(at === undefined ? 0 : (speeds[at]?.percent ?? 0))}
            labelOf={(option) =>
              speeds.find((step) => String(step.percent) === option)?.label ?? 'Off'
            }
            onPick={(option) => setSpeed(Number(option))}
          />
        </div>
        <FanSettings entity={entity} send={send} />
      </div>
    </div>
  );
};
