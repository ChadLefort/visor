import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';

import { useFrame } from '../data/store';
import { degrees } from '../today/weather';
import { Icon } from '../ui/Icon';
import { Choices } from './Choices';
import { climateReading, climateStatus } from './climate';
import { DetailHeader } from './DetailHeader';
import { useClimateTarget } from './useClimateTarget';
import { useHomeCall } from './useHomeCall';

// The side panel's width inside its padding, for laying out its choices.
const CHOICE_WIDTH = 376;

/** The big target with its steps, ahead of Home Assistant while the owner taps. */
const Target = ({
  entity,
  send,
}: {
  entity: FrameEntity;
  send: (call: FrameHomeCall) => Promise<boolean>;
}) => {
  const { target: shown, nudge } = useClimateTarget(entity, send);
  const off = entity.state === 'off';
  const status = climateStatus(entity);
  const reading = climateReading(entity);

  return (
    <div className="climate-main">
      <div className={`climate-status is-${status.tone}`}>
        <Icon name={status.icon} />
        {status.text}
      </div>
      <div className="climate-target-row">
        <button
          type="button"
          className="step"
          aria-label="Lower target"
          disabled={off || shown === undefined}
          onClick={() => nudge(-1)}
        >
          <Icon name="minus" size={36} />
        </button>
        <div className={off ? 'climate-target is-off' : 'climate-target'} aria-live="polite">
          {off || shown === undefined ? 'Off' : `${shown}°`}
        </div>
        <button
          type="button"
          className="step"
          aria-label="Raise target"
          disabled={off || shown === undefined}
          onClick={() => nudge(1)}
        >
          <Icon name="plus" size={36} />
        </button>
      </div>
      {reading && <div className="climate-now">{reading}</div>}
    </div>
  );
};

const Stats = ({ entity }: { entity: FrameEntity }) => {
  const outside = useFrame('today')?.weather;

  const stats = [
    ['Inside', entity.current === undefined ? undefined : degrees(entity.current)],
    ['Humidity', entity.humidity === undefined ? undefined : `${Math.round(entity.humidity)}%`],
    ['Outside', outside && degrees(outside.temperature)],
  ] as const;

  return (
    <div className="stats">
      {stats.map(([label, value]) =>
        value === undefined ? null : (
          <div key={label} className="stat">
            <span>{label}</span>
            <span className="stat-value">{value}</span>
          </div>
        ),
      )}
    </div>
  );
};

/** The thermostat: its target, modes, fan, presets and readings. */
export const ClimateDetail = ({ entity, onBack }: { entity: FrameEntity; onBack: () => void }) => {
  const home = useFrame('home');
  const { send } = useHomeCall(entity);
  const area = home?.areas.find(({ id }) => id === entity.area);

  const call = (service: FrameHomeCall['service'], data: FrameHomeCall['data']) =>
    void send({ entity: entity.id, service, data });

  return (
    <div className="detail">
      <DetailHeader title={entity.name} subtitle={area?.name} onBack={onBack} />
      <div className="detail-body">
        <Target entity={entity} send={send} />
        <aside className="climate-side">
          <Choices
            id="climate-mode"
            width={CHOICE_WIDTH}
            title="Mode"
            options={entity.hvacModes}
            current={entity.state}
            onPick={(mode) => call('set_hvac_mode', { mode })}
          />
          <Choices
            id="climate-fan"
            width={CHOICE_WIDTH}
            title="Fan"
            options={entity.fanModes}
            current={entity.fanMode}
            onPick={(mode) => call('set_fan_mode', { mode })}
          />
          <Choices
            id="climate-preset"
            width={CHOICE_WIDTH}
            title="Preset"
            options={entity.presets}
            current={entity.preset}
            onPick={(mode) => call('set_preset_mode', { mode })}
          />
          <Stats entity={entity} />
        </aside>
      </div>
    </div>
  );
};
