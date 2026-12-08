import { useEffect, useState, useSyncExternalStore } from 'react';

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
    let frame = requestAnimationFrame(function tick(now) {
      setTime(((now - start) / 1000) % loop);
      frame = requestAnimationFrame(tick);
    });

    return () => cancelAnimationFrame(frame);
  }, [running, still, loop]);

  return still ? rest : time;
};

// oxlint-disable-next-line visor/comments -- a visit to the site lasts under ten minutes
/** The ten-minute loop never comes round in a visit, so the line types once. */
export const useTypingClock = (running: boolean, delay: number) =>
  useClock(running, 600, 600) - delay;
