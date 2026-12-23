import { useEffect, useState } from 'react';

import { useStill } from './useStill';

// oxlint-disable-next-line visor/comments -- browsers hand out frames a little early or late
// A little under 1/30 s, so a frame that comes a hair early on a 60 Hz screen still counts.
export const FRAME = 30;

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
