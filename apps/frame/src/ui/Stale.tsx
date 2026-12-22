import { agoText } from '@visor/frame-shared/devices/format';

import { useFrame } from '../data/store';
import { useMinuteSelect } from '../time/clock';

export const Stale = () => {
  const connection = useFrame('connection');

  const label = useMinuteSelect((minute) =>
    connection.state !== 'offline'
      ? ''
      : connection.since === undefined
        ? "Can't reach Visor"
        : `Offline, updated ${agoText(Math.max(0, minute - connection.since))}`,
  );

  if (!label) return null;

  return (
    <div className="stale" role="status">
      {label}
    </div>
  );
};
