import { useEffect, useRef } from 'react';

/**
 * Sends a value as it moves at most once every `ms`, the latest one last, and at once with `flush`
 * when the owner lets go, so a slider never floods Home Assistant.
 */
export const useThrottled = <T>(send: (value: T) => void, ms = 250) => {
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef<{ value: T }>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const fire = () => {
    clearTimeout(timer.current);
    timer.current = undefined;

    if (!latest.current) return;

    last.current = Date.now();
    send(latest.current.value);
    latest.current = undefined;
  };

  const push = (value: T) => {
    latest.current = { value };

    const wait = ms - (Date.now() - last.current);

    if (wait <= 0) fire();
    else if (timer.current === undefined) timer.current = setTimeout(fire, wait);
  };

  return { push, flush: fire };
};
