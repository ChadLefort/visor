import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { nightClock } from '../time/schedule';

/**
 * Whether the idle screen shows the night clock: in the night hours unless Stay awake runs, or when
 * the quick controls asked for it.
 */
export const useNightClock = () => {
  const night = useFrame('night');
  const awake = useFrame('awake');
  const asked = useFrame('nightNow');
  const minute = useMinute();

  return nightClock(new Date(minute), night, awake, asked);
};
