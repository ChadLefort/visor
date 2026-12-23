import { FRAME } from '@visor/ui/dither/dither-eye';
import { useEffect, useState } from 'react';

import { useStill } from './useStill';

export const useClock = (running: boolean, loop: number, rest: number) => {
  const [time, setTime] = useState(0);
  const still = useStill();

  useEffect(() => {
    if (!running || still) return;

    const start = performance.now();
    let last = 0;
    let frame = requestAnimationFrame(function tick(now) {
      frame = requestAnimationFrame(tick);

      if (now - last < FRAME) return;

      last = now;
      setTime(((now - start) / 1000) % loop);
    });

    return () => cancelAnimationFrame(frame);
  }, [running, still, loop]);

  return still ? rest : time;
};
