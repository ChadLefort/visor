import { useEffect, useState } from 'react';

/** The slowest a reply shows, in characters a millisecond, so a short one still flows in. */
const FLOOR_RATE = 0.4;

/** The longest new text takes to show however much of it lands at once, like a whole reply. */
const CATCH_UP_MS = 1500;

/** The least time between two steps, so a reply renders about twenty times a second at most. */
export const STEP_MS = 50;

/** How long a word takes to fade in, with a step's stagger: its block keeps its words till then. */
const FADE_MS = 650;

export type Reveal = {
  text: string;
  shown: number;
  /** Characters a millisecond, worked out again each time more text arrives. */
  rate: number;
  /** The length `rate` was worked out for. */
  paced: number;
  /** When text was first paced and how much there was, which gives the model's own speed. */
  since?: { at: number; length: number };
  /** How much shows with every word done fading in, so it can render without them. */
  settled: number;
  /** What each step showed lately, until its words are done fading. */
  steps: readonly { at: number; shown: number }[];
};

export const startReveal = (text: string, shown: number): Reveal => ({
  text,
  shown,
  rate: FLOOR_RATE,
  paced: shown,
  settled: shown,
  steps: [],
});

// Through the end of a word, so no step shows half of one or half of a marker like a code fence.
const wordEnd = (text: string, target: number) => {
  if (target >= text.length) return text.length;

  const space = text.slice(target).search(/\s/);

  return space < 0 ? text.length : target + space + 1;
};

/**
 * What shows `elapsed` milliseconds after the last step, at `now`. Whenever more has arrived the
 * pace becomes the fastest of a steady floor, the model's own average speed, so the reveal never
 * falls behind it, and whatever still waits spread over `CATCH_UP_MS`, so even a reply that lands
 * whole shows within it.
 */
export const stepReveal = (reveal: Reveal, now: number, elapsed: number): Reveal => {
  const { text, shown } = reveal;
  let { rate, paced, since } = reveal;

  if (paced !== text.length) {
    since ??= { at: now, length: text.length };

    const model = now > since.at ? (text.length - since.length) / (now - since.at) : 0;

    rate = Math.max(FLOOR_RATE, (text.length - shown) / CATCH_UP_MS, model);
    paced = text.length;
  }

  const next = wordEnd(text, shown + Math.max(1, Math.ceil(rate * elapsed)));
  const faded = reveal.steps.filter((step) => now - step.at >= FADE_MS);

  return {
    text,
    rate,
    paced,
    since,
    shown: next,
    settled: Math.max(reveal.settled, ...faded.map((step) => step.shown)),
    steps: [...reveal.steps.slice(faded.length), { at: now, shown: next }],
  };
};

const commonLength = (a: string, b: string) => {
  let index = 0;

  while (index < a.length && index < b.length && a[index] === b[index]) index++;

  return index;
};

/** The same reveal with `text` in place of what it had: what's shown stays, as far as they agree. */
export const followText = (reveal: Reveal, text: string): Reveal => {
  const shown = commonLength(text, reveal.text.slice(0, reveal.shown));

  return { ...reveal, text, shown, settled: Math.min(reveal.settled, shown) };
};

const prefersStill = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A reply's text as it shows, and how much of it is done fading in. Text arrives in bursts, from a
 * few times a second to all at once, and this lets it out a few words at a time from where the
 * reader is. A `fresh` reply starts from nothing; one that was already there when the page opened
 * shows whole and reveals only what comes after. With motion reduced, it all shows at once.
 */
export const useRevealedText = (text: string, fresh: boolean) => {
  const [still] = useState(prefersStill);
  const [reveal, setReveal] = useState(() => startReveal(text, fresh && !still ? 0 : text.length));

  let next = reveal.text === text ? reveal : followText(reveal, text);

  if (still && next.shown < text.length) next = startReveal(text, text.length);

  if (next !== reveal) setReveal(next);

  const waiting = next.shown < text.length;

  useEffect(() => {
    if (!waiting) return;

    let last = performance.now();

    let frame = requestAnimationFrame(function step(now) {
      if (now - last >= STEP_MS) {
        const elapsed = now - last;

        last = now;
        setReveal((current) => stepReveal(current, now, elapsed));
      }

      frame = requestAnimationFrame(step);
    });

    return () => cancelAnimationFrame(frame);
  }, [waiting]);

  return { shown: text.slice(0, next.shown), settled: next.settled, still };
};
