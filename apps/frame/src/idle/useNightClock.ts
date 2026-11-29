import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { nightClock } from '../time/schedule';

export const useNightClock = () => {
  const night = useFrame('night');
  const awake = useFrame('awake');
  const asked = useFrame('nightNow');
  const minute = useMinute();

  return nightClock(new Date(minute), night, awake, asked);
};
