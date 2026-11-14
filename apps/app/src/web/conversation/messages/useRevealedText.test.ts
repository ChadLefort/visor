import { expect, it } from 'bun:test';

import { followText, type Reveal, startReveal, stepReveal } from './useRevealedText';

const WORDS = 'The cake is a lie, and the companion cube knows it well enough. ';

// Steps a reveal every 50 ms until all of it shows, or `limit` ms pass, and says how long it took.
const finish = (reveal: Reveal, from = 0, limit = 10_000) => {
  let current = reveal;
  let now = from;

  while (current.shown < current.text.length && now - from < limit) {
    now += 50;
    current = stepReveal(current, now, 50);
  }

  return { reveal: current, ms: now - from };
};

it('steps through the end of a word, never backwards, until all of it shows', () => {
  const text = WORDS.repeat(4);
  let reveal = startReveal(text, 0);
  let now = 0;

  while (reveal.shown < text.length) {
    now += 50;

    const next = stepReveal(reveal, now, 50);

    expect(next.shown).toBeGreaterThan(reveal.shown);

    if (next.shown < text.length) expect(text.slice(0, next.shown)).toMatch(/\s$/);

    reveal = next;
  }

  expect(stepReveal(reveal, now + 50, 50).shown).toBe(text.length);
});

it('takes a moment over a short reply that lands whole, rather than flashing it', () => {
  const { ms } = finish(startReveal(WORDS.repeat(2), 0));

  expect(ms).toBeGreaterThanOrEqual(200);
  expect(ms).toBeLessThanOrEqual(400);
});

it('shows a long reply that lands whole within about a second and a half', () => {
  const { ms } = finish(startReveal(WORDS.repeat(160), 0));

  expect(ms).toBeGreaterThan(1000);
  expect(ms).toBeLessThanOrEqual(1600);
});

it('keeps up with a model faster than its floor, a burst behind at most', () => {
  const text = WORDS.repeat(60);
  // 2,000 characters a second, arriving every 150 ms.
  const burst = 300;
  let reveal = startReveal(text.slice(0, burst), 0);
  let now = 0;

  for (let arrived = burst * 2; arrived <= text.length; arrived += burst) {
    for (let tick = 0; tick < 3; tick++) {
      now += 50;
      reveal = stepReveal(reveal, now, 50);
    }

    reveal = followText(reveal, text.slice(0, arrived));
  }

  // Never more than about two bursts behind, so never far behind a fast stream.
  expect(reveal.text.length - reveal.shown).toBeLessThan(burst * 2.5);
});

it('carries on from what shows when the text continues, and from where they agree when not', () => {
  const reveal = { ...startReveal('Hello there, cube', 0), shown: 13 };

  expect(followText(reveal, 'Hello there, cube and turret').shown).toBe(13);
  expect(followText(reveal, 'Hello world').shown).toBe(6);
});

it('counts text as settled only once the words a step let out have had time to fade in', () => {
  const text = WORDS.repeat(20);
  let reveal = startReveal(text, 0);

  for (let now = 50; now <= 600; now += 50) reveal = stepReveal(reveal, now, 50);

  expect(reveal.settled).toBe(0);

  const early = reveal.steps[0]?.shown ?? 0;

  reveal = stepReveal(reveal, 700, 50);

  expect(reveal.settled).toBe(early);
  expect(reveal.settled).toBeLessThan(reveal.shown);
  // Going back to where the texts agree takes what's settled back with it.
  expect(followText(reveal, 'Something else').settled).toBe(0);
});
