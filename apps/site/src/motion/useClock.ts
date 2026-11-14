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

/**
 * Seconds since `running` last turned on, looping every `loop` seconds. It stops while `running` is
 * off and starts from zero when it comes back on. With reduced motion it holds at `rest`, a moment
 * where the scene reads complete, instead of animating.
 */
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
