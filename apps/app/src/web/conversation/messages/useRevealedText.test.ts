import { expect, it } from 'bun:test';

import { typingUnits } from './typing-units';
import fixtures from './typing.fixtures.json';
import {
  BASE_PACE,
  DEADLINE_MS,
  followText,
  lengthensLine,
  MAX_PACE,
  REST_MS,
  type Reveal,
  startReveal,
  stepReveal,
} from './useRevealedText';

const WORDS = 'The cake is a lie, and the companion cube knows it well enough. ';
const FRAME = 1000 / 60;

type Frame = { at: number; shown: number; pace: number };

/**
 * Steps a reveal once a frame while `stream(now)` gives the text so far, until all of it shows or
 * `limit` ms pass, and keeps what each frame showed.
 */
const play = (
  reveal: Reveal,
  stream: (now: number) => string,
  {
    ended = () => false,
    limit = 20_000,
  }: { ended?: (now: number) => boolean; limit?: number } = {},
) => {
  const frames: Frame[] = [];
  let current = reveal;

  for (let now = FRAME; now <= limit; now += FRAME) {
    const text = stream(now);

    if (text !== current.text) current = followText(current, text, ended(now));

    current = stepReveal(current, now, ended(now));
    frames.push({ at: now, shown: current.shown, pace: current.pace });

    if (ended(now) && current.shown === text.length) break;
  }

  return { reveal: current, frames, ms: frames.at(-1)?.at ?? 0 };
};

const whole = (text: string) => () => text;
const always = () => true;

// The text a stream of `words` a second has sent by `now`, a burst every 150 ms as the server sends it.
const streaming = (text: string, wordsPerSecond: number, burstMs = 150) => {
  const words = text.match(/\S+\s*/g) ?? [];

  return (now: number) =>
    words
      .slice(0, Math.floor((Math.floor(now / burstMs) * burstMs * wordsPerSecond) / 1000))
      .join('');
};

it('types forward a letter at a time, through whole words only, until all of it shows', () => {
  const text = WORDS.repeat(3);
  const { frames, reveal } = play(startReveal(text, 0), whole(text), { ended: always });

  expect(reveal.shown).toBe(text.length);

  for (const [index, frame] of frames.entries())
    expect(frame.shown).toBeGreaterThanOrEqual(frames[index - 1]?.shown ?? 0);

  // A few letters a frame at most, never a whole word like "companion" at once.
  const steps = frames.slice(1).map((frame, index) => frame.shown - (frames[index]?.shown ?? 0));

  expect(Math.max(...steps)).toBeLessThan('companion'.length / 1.5);
});

it('types a burst the base pace can keep within a second at the base pace', () => {
  const text = WORDS;
  const { ms } = play(startReveal(text, 0), whole(text), { ended: always });

  // 13 words at 16 a second: what the options page's T2 typed at the pace the owner picked there.
  expect(BASE_PACE).toBe(16);
  expect(ms).toBeGreaterThanOrEqual(780);
  expect(ms).toBeLessThanOrEqual(880);
});

it('spreads each word evenly over its letters, so the letters land at an even rate', () => {
  const text = 'abcdefghij abcdefghij abcdefghij ';
  const { frames } = play(startReveal(text, 0), whole(text), { ended: always });
  const typingFrames = frames.filter((frame) => frame.shown < text.length);

  const perFrame = typingFrames
    .slice(1)
    .map((frame, index) => frame.shown - (typingFrames[index]?.shown ?? 0));

  // Eleven letters a word at sixteen words a second: 176 a second, about three a frame.
  expect(Math.min(...perFrame)).toBeGreaterThanOrEqual(2);
  expect(Math.max(...perFrame)).toBeLessThanOrEqual(4);
});

it('types each word as it arrives when the stream is slower than the base pace', () => {
  const text = WORDS.repeat(4);
  const stream = streaming(text, 10);
  const { frames } = play(startReveal('', 0), stream, { limit: 5000 });

  // Never more than a burst and a word behind what has arrived.
  for (const frame of frames) expect(stream(frame.at).length - frame.shown).toBeLessThan(40);

  expect(frames.every((frame) => frame.pace === BASE_PACE)).toBe(true);
});

it('speeds up smoothly to keep a faster stream no more than its deadline behind', () => {
  const text = WORDS.repeat(40);
  const stream = streaming(text, 35);
  const { frames } = play(startReveal('', 0), stream, { limit: 20_000 });
  const paces = frames.map((frame) => frame.pace);

  // The pace climbs from the base toward the stream's and stays under the most.
  expect(Math.max(...paces)).toBeGreaterThan(30);
  expect(Math.max(...paces)).toBeLessThanOrEqual(MAX_PACE);

  // No frame moves it more than a tenth of the way from the base to the most, even the last
  // words, which the deadline hurries a little.
  for (const [index, pace] of paces.entries())
    expect(Math.abs(pace - (paces[index - 1] ?? BASE_PACE))).toBeLessThan(
      (MAX_PACE - BASE_PACE) / 10,
    );

  // About a second behind, the words a second of arrival ago.
  const arrivedAt = (length: number) =>
    frames.find((frame) => stream(frame.at).length >= length)?.at ?? 0;

  for (const frame of frames.filter((each) => each.shown > 0 && each.shown < text.length - 200))
    expect(frame.at - arrivedAt(frame.shown)).toBeLessThan(DEADLINE_MS);
});

it('types a long reply that lands whole within its deadline, however long it is', () => {
  const text = WORDS.repeat(150);
  const { ms, frames } = play(startReveal(text, 0), whole(text), { ended: always });

  expect(ms).toBeGreaterThan(DEADLINE_MS - 200);
  expect(ms).toBeLessThanOrEqual(DEADLINE_MS + 50);

  // Still letter by letter, many a frame but evenly: no frame shows more than a fair share.
  const steps = frames.slice(1).map((frame, index) => frame.shown - (frames[index]?.shown ?? 0));

  expect(Math.max(...steps)).toBeLessThan((text.length / (DEADLINE_MS / FRAME)) * 1.5);
});

it('waits for a last word that may still be arriving, and types it once the reply rests or ends', () => {
  const text = 'The cake is a li';

  const rested = play(startReveal(text, 0), whole(text), {
    ended: (now) => now > 2000,
    limit: 3000,
  });

  const shownBy = (at: number) => rested.frames.find((frame) => frame.at >= at)?.shown;

  expect(shownBy(250)).toBe('The cake is a '.length);
  expect(shownBy(REST_MS + 200)).toBe(text.length);

  const ended = play(startReveal(text, 0), whole(text), { ended: always });

  expect(ended.reveal.shown).toBe(text.length);
  expect(ended.ms).toBeLessThan(REST_MS);
});

it('shows a word with Markdown in it whole rather than its syntax a letter at a time', () => {
  const text = 'Run `bun run check` now ';
  const { frames } = play(startReveal(text, 0), whole(text), { ended: always });
  const shown = new Set(frames.map((frame) => text.slice(0, frame.shown)));

  expect(shown).toContain('Run `bun run check` ');
  expect([...shown].some((each) => each.split('`').length % 2 === 0)).toBe(false);
});

it('carries on from what shows when the text continues, and from where they agree when not', () => {
  const reveal = { ...startReveal('Hello there, cube', 0), shown: 13 };

  expect(followText(reveal, 'Hello there, cube and turret').shown).toBe(13);
  expect(followText(reveal, 'Hello world').shown).toBe(6);
});

it('scans only the newest block again as a long reply grows, to the same units as a whole scan', () => {
  const text = Array.from(
    { length: 12 },
    (_, index) =>
      `## Step ${index}\n\nRun \`bun run check\` and *see* it.\n\n- One\n- Two\n\n\`\`\`ts\nconst a = ${index};\n\`\`\``,
  ).join('\n\n');

  let reveal = startReveal('', 0);

  for (let length = 7; length <= text.length; length += 37) {
    reveal = followText(reveal, text.slice(0, length));
    expect(reveal.units).toEqual(typingUnits(text.slice(0, length), 'streaming'));
  }
});

// The phone's port steps through the same frames, so a reply types alike on both.
it.each(fixtures.reveals)('types as the phone does: $name', ({ text, shown, ended, steps }) => {
  let reveal = startReveal(text, shown, ended);

  const typed = steps.map((step) => {
    const stepEnded = step.ended ?? false;

    if (step.text !== undefined && step.text !== reveal.text)
      reveal = followText(reveal, step.text, stepEnded);

    reveal = stepReveal(reveal, step.at, stepEnded);

    return reveal.shown;
  });

  expect(typed).toEqual(steps.map((step) => step.shown));
});

it('types onto a line without parsing it again only while what types is plain words', () => {
  const text = 'The cake is a lie.\n\nRun **it** at https://example.com now';
  const from = (part: string) => text.indexOf(part);
  const to = (part: string) => text.indexOf(part) + part.length;

  expect(lengthensLine(text, from(' cake'), to('a lie.'))).toBe(true);
  // A new line, Markdown or a heading's closing mark changes what the text before it is.
  expect(lengthensLine(text, from(' lie'), to('Run'))).toBe(false);
  expect(lengthensLine(text, from(' **'), to('**it'))).toBe(false);
  expect(lengthensLine('## Issue', 8, 10)).toBe(true);
  expect(lengthensLine('## Issue #4', 8, 10)).toBe(false);
  // A web address turns into a link as it grows, so none of its letters, or what follows it, can.
  expect(lengthensLine(text, from(' https'), to('https'))).toBe(true);
  expect(lengthensLine(text, to('https://'), to('https://ex'))).toBe(false);
  expect(lengthensLine(text, to('example.com'), to('now'))).toBe(false);
});
