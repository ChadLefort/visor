import { useEffect, useState, useSyncExternalStore } from 'react';

// oxlint-disable-next-line visor/comments -- browsers hand out frames a little early or late
// A little under 1/30 s, so a frame that comes a hair early on a 60 Hz screen still counts.
export const FRAME = 30;

const REDUCE = '(prefers-reduced-motion: reduce)';

const subscribe = (onChange: () => void) => {
  const query = matchMedia(REDUCE);

  query.addEventListener('change', onChange);

  return () => query.removeEventListener('change', onChange);
};

/**
 * Whether the visitor asks for reduced motion, kept current as the setting changes. The static page
 * renders as if not, and hydration matches it before the first client render takes the real value.
 */
export const useReducedMotion = () =>
  useSyncExternalStore(
    subscribe,
    () => matchMedia(REDUCE).matches,
    () => false,
  );

export const useClock = (running: boolean, loop: number, rest: number) => {
  const [time, setTime] = useState(0);
  const still = useReducedMotion();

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
