import { expect, test } from 'bun:test';

import { typingTime } from '../motion/typed';
import {
  ACT_LINE,
  NEEDS_ITEMS,
  NEEDS_LOOP,
  NEEDS_REST,
  needsRows,
  pointerAt,
  SORT_AT,
} from './needs-timeline';

const STEP = 0.05;

const titles = (t: number) => needsRows(t).map(({ item }) => item.title);

test('items arrive one at a time, each after those already there, until the list sorts', () => {
  expect(titles(0)).toEqual([]);

  for (let t = 0; t + STEP < SORT_AT; t += STEP) {
    const before = titles(t);
    const after = titles(t + STEP);

    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.length - before.length).toBeLessThanOrEqual(1);
  }
});

test('the list sorts so what cannot wait leads', () => {
  const ranks = needsRows(SORT_AT).map(({ item }) => item.rank);

  expect(ranks).toEqual(ranks.toSorted((a, b) => a - b));
});

test('acting on an item labels it, then it clears before the loop starts again', () => {
  for (const item of NEEDS_ITEMS) {
    if (!item.done) continue;

    expect(needsRows(item.done.at).find((row) => row.item === item)).toMatchObject({ acted: true });
    expect(titles(NEEDS_LOOP)).not.toContain(item.title);
  }
});

test('the pointer is on each item as it is acted on', () => {
  for (const { title, done } of NEEDS_ITEMS) {
    if (done) expect(titles(done.at)[pointerAt(done.at) ?? -1]).toBe(title);
  }
});

test('the reduced-motion moment shows the second line typed out, with the list still showing', () => {
  expect(NEEDS_REST - SORT_AT).toBeGreaterThan(typingTime(ACT_LINE));
  expect(needsRows(NEEDS_REST).length).toBeGreaterThan(0);
});
