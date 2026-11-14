import type { FrameEntity } from '@visor/shared/frame';

import { useFrame } from '../data/store';
import { Icon } from '../ui/Icon';
import { humanize } from './climate';
import { DetailHeader } from './DetailHeader';
import { lockCall, unavailable } from './entity';
import { useHomeCall } from './useHomeCall';

import './devices.css';

// The ring's tone: settled when locked, a warning while open, danger when it jammed.
const toneOf = (state: string) =>
  state === 'locked'
    ? 'is-locked'
    : state === 'jammed'
      ? 'is-jammed'
      : state === 'unlocked' || state === 'open'
        ? 'is-open'
        : 'is-moving';

/**
 * A lock: what it is in a big ring, the one button that changes it, and its door and battery when
 * its device reports them. Unlocking always asks first, locking never does; Visor decides which,
 * so the ring only ever shows what Home Assistant says.
 */
export const LockDetail = ({ entity, onBack }: { entity: FrameEntity; onBack: () => void }) => {
  const home = useFrame('home');
  const { send } = useHomeCall(entity);
  const area = home?.areas.find(({ id }) => id === entity.area);
  const locked = entity.state === 'locked';
  const off = unavailable(entity);

  const facts = [
    ['Door', entity.doorOpen === undefined ? undefined : entity.doorOpen ? 'Open' : 'Closed'],
    ['Battery', entity.battery === undefined ? undefined : `${Math.round(entity.battery)}%`],
  ] as const;

  return (
    <div className="detail">
      <DetailHeader title={entity.name} subtitle={area?.name} onBack={onBack} />
      <div className="detail-body">
        <div className="lock-main">
          <div className={`lock-ring ${toneOf(entity.state)}`} aria-live="polite">
            <Icon name={locked ? 'lock' : 'unlock'} size={96} strokeWidth={1.6} />
            <span className="lock-state">{off ? 'Unavailable' : humanize(entity.state)}</span>
          </div>
          <button
            type="button"
            className="lock-action"
            disabled={off}
            onClick={() => void send(lockCall(entity))}
          >
            <Icon name={locked ? 'unlock' : 'lock'} size={22} />
            {locked ? 'Unlock' : 'Lock'}
          </button>
          <span className="lock-note">
            {locked ? 'Unlocking asks first.' : 'Locks right away.'}
          </span>
        </div>
        <div className="lock-facts">
          {facts.map(([label, value]) =>
            value === undefined ? null : (
              <div key={label} className="lock-fact">
                <span>{label}</span>
                <span className="lock-fact-value">{value}</span>
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
};
