import { useEffect, useState } from 'react';

import { splitStreaming } from './streaming-markdown';
import { type Progress, type TypingUnit, typingUnits } from './typing-units';

/**
 * How fast a reply types when the stream keeps ahead of it, in words a second, each word's letters
 * spread evenly over its share. T2 on the options page, set to 20 there, measured about 88
 * characters a second, since its timers run late; 16 words a second is that pace here.
 */
export const BASE_PACE = 16;

/** The fastest a reply types to catch up with a stream ahead of it, while it still reads as typing. */
export const MAX_PACE = 40;

/** How far behind the stream typing aims to stay, so a burst types out over about this long. */
const LAG_MS = 1000;

/**
 * The longest any word waits once it has arrived. A stream faster than `MAX_PACE` for long, or a
 * long reply landing at once, types faster than that to keep it, so a reply finishes this long
 * after its last word arrives at most.
 */
export const DEADLINE_MS = 1500;

/** How quickly the pace eases toward what the words waiting ask for. */
const EASE_MS = 300;

/** How long a last word that may still be arriving waits for the rest before it types anyway. */
export const REST_MS = 300;

// About a frame: the least time left to keep a deadline, and how long ago a letter can be due
// before typing takes it as having waited for the stream and starts again from now.
const FRAME_MS = 16;

export type Reveal = {
  text: string;
  /** Whether the reply has ended, or rested long enough that its last plain word is whole. */
  progress: Progress;
  units: readonly TypingUnit[];
  shown: number;
  /** Words a second. */
  pace: number;
  /** When the next letter is due. */
  due: number;
  /** When the last step ran. */
  at?: number;
  /** How many units there were when more arrived, and when, while any of them waits to type. */
  arrivals: readonly { count: number; at: number }[];
  /** How many units have arrived. */
  counted: number;
  /** The text's length when it last changed, and when. */
  changed?: { length: number; at: number };
};

const progressOf = (ended: boolean): Progress => (ended ? 'ended' : 'streaming');

export const startReveal = (text: string, shown: number, ended = false): Reveal => ({
  text,
  progress: progressOf(ended),
  units: typingUnits(text, progressOf(ended)),
  shown,
  pace: BASE_PACE,
  due: 0,
  arrivals: [],
  counted: 0,
});

/**
 * `text`'s units, keeping those of `reveal` up to the reply's last settled block when the texts
 * agree that far, so a long reply scans only its newest block again.
 */
const unitsFor = (reveal: Reveal, text: string, progress: Progress) => {
  const split = splitStreaming(text).head.length;

  if (reveal.text.length < split || !text.startsWith(reveal.text.slice(0, split)))
    return typingUnits(text, progress);

  const kept = reveal.units.filter((unit) => unit.end <= split);

  return [...kept, ...typingUnits(text, progress, split)];
};

// The first unit that hasn't all typed.
const typing = (units: readonly TypingUnit[], shown: number) => {
  let low = 0;
  let high = units.length;

  while (low < high) {
    const middle = (low + high) >> 1;

    if ((units[middle]?.end ?? 0) > shown) high = middle;
    else low = middle + 1;
  }

  return low;
};

/**
 * Words a second: toward what keeps the words waiting about `LAG_MS` behind, between the base and
 * the most, eased so it never jumps; then faster if any word would otherwise wait past its deadline.
 */
const paceFor = (reveal: Reveal, next: number, now: number) => {
  const waiting = reveal.units.length - next;
  const wanted = Math.min(MAX_PACE, Math.max(BASE_PACE, (waiting * 1000) / LAG_MS));
  const elapsed = now - (reveal.at ?? now);
  const eased = reveal.pace + (wanted - reveal.pace) * (1 - Math.exp(-elapsed / EASE_MS));

  return reveal.arrivals.reduce(
    (pace, arrival) =>
      Math.max(
        pace,
        ((arrival.count - next) * 1000) / Math.max(FRAME_MS, arrival.at + DEADLINE_MS - now),
      ),
    eased,
  );
};

// The reveal with what arrived and whether its text is finished brought up to `now`.
const follow = (reveal: Reveal, now: number, ended: boolean): Reveal => {
  const { text } = reveal;

  const changed =
    reveal.changed?.length === text.length ? reveal.changed : { length: text.length, at: now };

  const progress = ended ? 'ended' : now - changed.at >= REST_MS ? 'rested' : 'streaming';
  const units = progress === reveal.progress ? reveal.units : unitsFor(reveal, text, progress);
  const arrived = units.length > reveal.counted;

  if (changed === reveal.changed && units === reveal.units && !arrived) return reveal;

  return {
    ...reveal,
    changed,
    progress,
    units,
    counted: units.length,
    arrivals: arrived ? [...reveal.arrivals, { count: units.length, at: now }] : reveal.arrivals,
  };
};

/**
 * What shows at `now`. Each unit takes a word's share of a second at the pace, its letters spread
 * evenly over it, so a burst of text types out as an even run rather than landing at once. Typing
 * that has caught up with the stream types the next words as soon as they arrive.
 */
export const stepReveal = (reveal: Reveal, now: number, ended = false): Reveal => {
  const current = follow(reveal, now, ended);
  const { units } = current;
  let next = typing(units, current.shown);

  if (next >= units.length) return current;

  const pace = paceFor(current, next, now);
  let { shown } = current;
  let due = Math.max(current.due, now - FRAME_MS);

  while (next < units.length && due <= now) {
    const unit = units[next];

    if (!unit) break;

    shown = Math.min(unit.end, Math.max(shown + 1, unit.from));
    due += 1000 / pace / (unit.end - unit.from + 1);

    if (shown >= unit.end) next++;
  }

  return {
    ...current,
    shown,
    pace,
    due,
    at: now,
    arrivals: current.arrivals.filter((arrival) => arrival.count > next),
  };
};

const commonLength = (a: string, b: string) => {
  let index = 0;

  while (index < a.length && index < b.length && a[index] === b[index]) index++;

  return index;
};

/** The same reveal with `text` in place of what it had: what's shown stays, as far as they agree. */
export const followText = (reveal: Reveal, text: string, ended = false): Reveal => {
  const shown = commonLength(text, reveal.text.slice(0, reveal.shown));
  const units = unitsFor(reveal, text, progressOf(ended));

  return {
    ...reveal,
    text,
    shown,
    progress: progressOf(ended),
    units,
    counted: Math.min(reveal.counted, units.length),
    arrivals: reveal.arrivals.map((arrival) => ({
      ...arrival,
      count: Math.min(arrival.count, units.length),
    })),
  };
};

const prefersStill = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A reply's text as it shows. Text arrives in bursts, from a few times a second to all at once, and
 * this types it out a letter at a time at an even pace from where the reader is. A `fresh` reply
 * starts from nothing; one that was already there when the page opened shows whole and types only
 * what comes after. Once it has `ended`, its last word types without waiting for more. With motion
 * reduced, it all shows at once.
 */
export const useRevealedText = (text: string, fresh: boolean, ended: boolean) => {
  const [still] = useState(prefersStill);

  const [reveal, setReveal] = useState(() =>
    startReveal(text, fresh && !still ? 0 : text.length, ended),
  );

  let next = reveal.text === text ? reveal : followText(reveal, text, ended);

  if (still && next.shown < text.length) next = startReveal(text, text.length, ended);

  if (next !== reveal) setReveal(next);

  const waiting = next.shown < text.length;

  useEffect(() => {
    if (!waiting) return;

    let frame = requestAnimationFrame(function step(now) {
      setReveal((current) => stepReveal(current, now, ended));
      frame = requestAnimationFrame(step);
    });

    return () => cancelAnimationFrame(frame);
  }, [waiting, ended]);

  return { shown: text.slice(0, next.shown), still };
};
