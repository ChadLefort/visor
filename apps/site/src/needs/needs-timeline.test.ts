import { expect, test } from 'bun:test';

import { typingTime } from '../motion/typed';
import { ACT_LINE, NEEDS_REST, needsRows, SORT_AT } from './needs-timeline';

const titles = (t: number) => needsRows(t).map(({ item }) => item.title);

test('items arrive one at a time, in the order they came in', () => {
  expect(titles(0)).toEqual([]);
  expect(titles(1)).toEqual(['Team standup', 'Merge test-chambers#135']);
});

test('the list sorts so what cannot wait leads', () => {
  expect(titles(SORT_AT)[0]).toBe('Should the banner be dismissible?');
});

test('acting on an item labels it, then it clears', () => {
  expect(needsRows(4.5)[0]).toMatchObject({ acted: true });
  expect(titles(5.5)).not.toContain('Should the banner be dismissible?');
});

test('the reduced-motion moment shows the second line typed out, with the list still showing', () => {
  expect(NEEDS_REST - SORT_AT).toBeGreaterThan(typingTime(ACT_LINE));
  expect(needsRows(NEEDS_REST).length).toBeGreaterThan(0);
});
