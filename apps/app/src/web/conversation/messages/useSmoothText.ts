import { useEffect, useState } from 'react';

/** How long the shown text takes to catch up with what has arrived, however much that is. */
const CATCH_UP_MS = 320;

/** The least time between two steps, so a reply renders about thirty times a second at most. */
const STEP_MS = 32;

/**
 * How much of `text` shows `elapsed` milliseconds after `shown` characters did: a share of what's
 * still to come, so a long burst moves fast and the last of it eases in, and always through the
 * end of a word, so no step shows half of one or half of a marker like a code fence.
 */
export const revealed = (text: string, shown: number, elapsed: number) => {
  const waiting = text.length - shown;

  if (waiting <= 0) return text.length;

  const target =
    shown + Math.max(1, Math.ceil((waiting * Math.min(elapsed, CATCH_UP_MS)) / CATCH_UP_MS));

  const space = text.slice(target).search(/\s/);

  return space < 0 ? text.length : target + space + 1;
};

const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A streaming reply's text as it shows: it arrives in bursts a few times a second, and this lets
 * each burst out a few words at a time, so the reply flows instead of jumping. Text that's there
 * when the reply first shows, or that replaces what was there, shows whole.
 */
export const useSmoothText = (text: string) => {
  const [state, setState] = useState({ text, shown: text.length });

  // What arrived is the same reply, longer; anything else is another one, which shows as it is.
  const next =
    state.text === text
      ? state
      : {
          text,
          shown: text.startsWith(state.text.slice(0, state.shown))
            ? Math.min(state.shown, text.length)
            : text.length,
        };

  if (next !== state) setState(next);

  const { shown } = next;
  const waiting = shown < text.length;

  useEffect(() => {
    if (!waiting) return;

    // With motion reduced, each burst shows whole on the next frame.
    const whole = prefersReducedMotion();
    let last = performance.now();

    let frame = requestAnimationFrame(function step(now) {
      if (whole || now - last >= STEP_MS) {
        const elapsed = whole ? CATCH_UP_MS : now - last;

        last = now;
        setState((current) => ({
          text: current.text,
          shown: revealed(current.text, current.shown, elapsed),
        }));
      }

      frame = requestAnimationFrame(step);
    });

    return () => cancelAnimationFrame(frame);
  }, [waiting]);

  return text.slice(0, shown);
};
