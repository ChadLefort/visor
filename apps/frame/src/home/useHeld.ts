import { useEffect, useRef, useState } from 'react';

// After Home Assistant took a change, what the owner set waits this long for it to report back.
const SETTLE_MS = 10_000;

type Held<T> = { value: T; from: unknown };

/**
 * A value as the frame shows it: what the owner just set, at once, until Home Assistant agrees, the
 * wait after it took the change runs out, or the change failed. With `until: 'change'` any new
 * `reported` value from Home Assistant, the value itself unless given, ends the hold; with `'match'`
 * only the wait does, for a slider whose earlier values are still coming back.
 */
export const useHeld = <T>(
  actual: T,
  until: 'change' | 'match' = 'change',
  reported: unknown = actual,
) => {
  const [held, setHeld] = useState<Held<T>>();
  const latest = useRef<Held<T>>(undefined);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(settle.current), []);

  const release = (mark: Held<T>) => setHeld((current) => (current === mark ? undefined : current));

  /**
   * Shows `value` now. Answers what to call with whether Home Assistant took the change, which
   * passes that answer on; a newer hold makes it do nothing else.
   */
  const hold = (value: T) => {
    const mark = { value, from: reported };

    clearTimeout(settle.current);
    latest.current = mark;
    setHeld(mark);

    return (ok: boolean) => {
      if (latest.current !== mark) return ok;

      if (ok) settle.current = setTimeout(() => release(mark), SETTLE_MS);
      else release(mark);

      return ok;
    };
  };

  const shows = held !== undefined && (until === 'match' || held.from === reported);

  return { value: shows ? held.value : actual, hold };
};
