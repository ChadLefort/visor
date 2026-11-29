import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { agoText } from '../time/format';

export const Stale = () => {
  const connection = useFrame('connection');
  const minute = useMinute();

  if (connection.state !== 'offline') return null;

  return (
    <div className="stale" role="status">
      {connection.since === undefined
        ? "Can't reach Visor"
        : `Offline, updated ${agoText(Math.max(0, minute - connection.since))}`}
    </div>
  );
};
