import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { LINK_SCHEME } from '@/web/shared/markdown/syntax';

import { splitStreaming } from './streaming-markdown';
import { type Progress, type TypingUnit, typingUnits } from './typing-units';

/**
 * Words a second when the stream keeps ahead. The options page's T2 at 20 measured about 88
 * characters a second, as its timers run late; 16 matches that.
 */
export const BASE_PACE = 16;

/** The fastest a reply types to catch up with a stream ahead of it, while it still reads as typing. */
export const MAX_PACE = 40;

/** How far behind the stream typing aims to stay, so a burst types out over about this long. */
const LAG_MS = 1000;

/**
 * The longest any word waits once it has arrived: a faster stream, or a long reply landing at
 * once, types faster than `MAX_PACE` to keep it.
 */
export const DEADLINE_MS = 1500;

const EASE_MS = 300;

/** How long a last word that may still be arriving waits for the rest before it types anyway. */
export const REST_MS = 300;

// About a frame: the least time left to keep a deadline, and how long ago a letter can be due
// before typing takes it as having waited for the stream and starts again from now.
const FRAME_MS = 16;

export type Reveal = {
  text: string;
  progress: Progress;
  units: readonly TypingUnit[];
  shown: number;
  pace: number;
  due: number;
  at?: number;
  /** How many units there were when more arrived, and when, while any of them waits to type. */
  arrivals: readonly { count: number; at: number }[];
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

// Keeps `reveal`'s units up to the last settled block when the texts agree that far, so a long
// reply scans only its newest block again.
const unitsFor = (reveal: Reveal, text: string, progress: Progress) => {
  const split = splitStreaming(text).head.length;

  if (reveal.text.length < split || !text.startsWith(reveal.text.slice(0, split)))
    return typingUnits(text, progress);

  const kept = reveal.units.filter((unit) => unit.end <= split);

  return [...kept, ...typingUnits(text, progress, split)];
};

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

// Eases toward the pace that keeps waiting words about `LAG_MS` behind, then speeds up for any
// word that would pass its deadline.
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

/** What shows at `now`: each unit takes a word's share of a second at the pace, so a burst types out evenly. */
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

// Letters, digits, spaces and plain punctuation: nothing that starts a line or Markdown.
const PLAIN = /^[\p{L}\p{M}\p{N}\p{Zs}\p{Pd}\p{Pi}\p{Pf},.;:?'"()]*$/u;

const wordBefore = (text: string, end: number) => {
  let start = end;

  while (start > 0 && !/\s/.test(text[start - 1] ?? '')) start--;

  return text.slice(start, end);
};

/**
 * Whether typing `from` to `to` only lengthens the line, so it shows without parsing again: plain
 * letters, and no web address, which becomes a link as it grows.
 */
export const lengthensLine = (text: string, from: number, to: number) =>
  PLAIN.test(text.slice(from, to)) &&
  !LINK_SCHEME.test(wordBefore(text, from)) &&
  !LINK_SCHEME.test(wordBefore(text, to));

type Drawn = { text: string; shown: number };

const typedAfter = (text: string, mark: number, shown: number) => text.slice(mark, shown).trimEnd();

/** The span the newest letters go in (`StreamRun`), the text before the cursor's mark, and the letters typed since. */
type Run = { element?: HTMLSpanElement; before: string; typed: string };

const paint = (run: Run) => {
  const text = run.before + run.typed;

  if (run.element && run.element.textContent !== text) run.element.textContent = text;
};

const attachRun = (run: Run, before: string, element: HTMLSpanElement) => {
  run.element = element;
  run.before = before;
  paint(run);

  return () => {
    if (run.element === element) run.element = undefined;
  };
};

const prefersStill = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A reply's text typed out a letter at a time at an even pace. A `fresh` reply starts from nothing;
 * one already there when the page opened shows whole. Once `ended`, its last word types without
 * waiting; with motion reduced, it all shows at once. `run` takes the letters typed onto its last
 * line since React drew (`StreamRun`).
 */
export const useRevealedText = (text: string, fresh: boolean, ended: boolean) => {
  const [still] = useState(prefersStill);
  const [start] = useState(() => startReveal(text, fresh && !still ? 0 : text.length, ended));
  const [drawn, setDrawn] = useState<Drawn>({ text, shown: start.shown });
  const reveal = useRef(start);
  const run = useRef<Run>({ before: '', typed: '' });
  const base = useRef({ drawn, mark: 0 });

  let next =
    drawn.text === text
      ? drawn
      : { text, shown: commonLength(text, drawn.text.slice(0, drawn.shown)) };

  if (still && next.shown < text.length) next = { text, shown: text.length };

  if (next !== drawn) setDrawn(next);

  useLayoutEffect(() => {
    const mark = drawn.text.slice(0, drawn.shown).trimEnd().length;

    if (reveal.current.text !== drawn.text)
      reveal.current = followText(reveal.current, drawn.text, ended);

    base.current = { drawn, mark };
    run.current.typed = typedAfter(drawn.text, mark, reveal.current.shown);
    paint(run.current);
  }, [drawn, ended]);

  const waiting = next.shown < text.length;

  // Letters that only lengthen the line go in the run, before the cursor, so a line types without the
  // reply drawing again. Anything else, and catching up with the text, draws it again.
  useEffect(() => {
    if (!waiting) return;

    let frame = requestAnimationFrame(function step(now) {
      const { drawn: from, mark } = base.current;

      paint(run.current);
      reveal.current = stepReveal(reveal.current, now, ended);

      const { shown } = reveal.current;

      if (
        shown !== from.shown &&
        (shown === from.text.length ||
          !run.current.element ||
          !lengthensLine(from.text, mark, shown))
      )
        setDrawn({ text: from.text, shown });
      else run.current.typed = typedAfter(from.text, mark, shown);

      frame = requestAnimationFrame(step);
    });

    return () => cancelAnimationFrame(frame);
  }, [waiting, ended]);

  const attach = (before: string) => (element: HTMLSpanElement) =>
    attachRun(run.current, before, element);

  return { shown: text.slice(0, next.shown), still, run: attach };
};
