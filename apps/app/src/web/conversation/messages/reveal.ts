import { LINK_SCHEME } from '~/web/shared/markdown/syntax';

import { splitStreaming } from './streaming-markdown';
import { typingUnits } from './typing-units';
import type { Progress, TypingUnit } from './typing-units';

const BASE_PACE = 16;

const MAX_PACE = 40;

const LAG_MS = 1000;

const DEADLINE_MS = 1500;

const EASE_MS = 300;

const REST_MS = 300;

// About a frame: the least time left to keep a deadline, and how long ago a letter can be due
// before typing takes it as having waited for the stream and starts again from now.
const FRAME_MS = 16;

type Reveal = {
  text: string;
  progress: Progress;
  units: readonly TypingUnit[];
  shown: number;
  pace: number;
  due: number;
  at?: number;
  arrivals: readonly { count: number; at: number }[];
  counted: number;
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

const unitsFor = (reveal: Reveal, text: string, progress: Progress) => {
  const split = splitStreaming(text).head.length;

  if (reveal.text.length < split || !text.startsWith(reveal.text.slice(0, split))) {
    return typingUnits(text, progress);
  }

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

export const commonLength = (a: string, b: string) => {
  let index = 0;

  while (index < a.length && index < b.length && a[index] === b[index]) index++;

  return index;
};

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

const PLAIN = /^[\p{L}\p{M}\p{N}\p{Zs}\p{Pd}\p{Pi}\p{Pf},.;:?'"()]*$/u;

const wordBefore = (text: string, end: number) => {
  let start = end;

  while (start > 0 && !/\s/.test(text[start - 1] ?? '')) start--;

  return text.slice(start, end);
};

export const lengthensLine = (text: string, from: number, to: number) =>
  PLAIN.test(text.slice(from, to)) &&
  !LINK_SCHEME.test(wordBefore(text, from)) &&
  !LINK_SCHEME.test(wordBefore(text, to));
