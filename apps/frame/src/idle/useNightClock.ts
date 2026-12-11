import { useFrame } from '../data/store';
import { useMinuteSelect } from '../time/clock';
import { nightClock } from '../time/schedule';

export const useNightClock = () => {
  const night = useFrame('night');
  const awake = useFrame('awake');
  const asked = useFrame('nightNow');

  return useMinuteSelect((minute) => nightClock(new Date(minute), night, awake, asked));
};
