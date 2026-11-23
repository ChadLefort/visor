import type { FrameEntity } from '@visor/shared/frame';
import { cardBox, type CardSize } from '@visor/shared/frame-cards';
import type { FrameIconName } from '@visor/shared/frame-icons';

import type { View } from '../active/view';
import { CardIcon } from '../ui/OwnerIcon';
import { fanHasView, fanSpeedAt, fanSpeeds, fanStatus, speedsFit } from './devices';
import { unavailable } from './entity';
import { Switch } from './LightDetail';
import { CardHead } from './SmallCards';
import { useHeld } from './useHeld';
import { useHomeCall } from './useHomeCall';

import './devices.css';

// A small card's padding, 18 px each side.
const PADDING = 36;

const FanSpeeds = ({
  entity,
  at,
  onSpeed,
}: {
  entity: FrameEntity;
  at: number | undefined;
  onSpeed: (percent: number) => void;
}) => (
  <div className="segments is-stretch fan-speeds" role="group" aria-label="Speed">
    {fanSpeeds(entity).map(({ percent, label }, index) => (
      <button
        key={percent}
        type="button"
        className={index === at ? 'segment is-on' : 'segment'}
        aria-pressed={index === at}
        disabled={unavailable(entity)}
        onClick={() => onSpeed(percent)}
      >
        {label}
      </button>
    ))}
  </div>
);

/**
 * A fan: its speeds by the switch when they fit, else just the switch, and the arrow to its screen
 * when it does more than turn on and off.
 */
export const FanCard = ({
  entity,
  icon,
  size,
  tab,
  onView,
}: {
  entity: FrameEntity;
  icon?: FrameIconName;
  size: CardSize;
  tab: string;
  onView: (view: View) => void;
}) => {
  const { state, send, toggle } = useHomeCall(entity);
  const speed = useHeld(entity.percentage);
  const on = state === 'on';
  const at = fanSpeedAt(entity, on ? speed.value : 0);
  const fits = speedsFit(entity, cardBox(size).width - PADDING);

  const setSpeed = (percent: number) => {
    const settle = speed.hold(percent);

    void send(
      { entity: entity.id, service: 'set_percentage', data: { percentage: percent } },
      'on',
    ).then(settle);
  };

  return (
    <div className={on ? 'tile small-card is-on' : 'tile small-card'}>
      <CardHead
        glyph={
          <span className={on ? 'tile-icon is-accent' : 'tile-icon'}>
            <CardIcon owner={icon} name="fan" />
          </span>
        }
        name={entity.name}
        status={fanStatus(entity, on, speed.value)}
        onDetail={
          fanHasView(entity)
            ? () => onView({ tab, detail: { kind: 'fan', id: entity.id } })
            : undefined
        }
      />
      <div className="card-control is-end">
        {fits && <FanSpeeds entity={entity} at={at} onSpeed={setSpeed} />}
        <Switch on={on} label={entity.name} disabled={unavailable(entity)} onToggle={toggle} />
      </div>
    </div>
  );
};
