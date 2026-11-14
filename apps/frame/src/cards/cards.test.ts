import { expect, it } from 'bun:test';

import { DIAL, dialPaths, dialPlan, dialText } from './dial';
import { sparkPaths } from './graph';

it("draws a day's readings as a smooth curve that never overshoots, with a flat area under it", () => {
  const day = [
    [0, 70.7],
    [3600, 71.7],
    [7200, 71.2],
  ] as const;

  const paths = sparkPaths(day);

  // The peak's tangent is flat, so the curve turns at the reading and never above it.
  expect(paths?.line).toBe('M 0 36 C 16.7 25.3 33.3 4 50 4 C 66.7 4 83.3 14.7 100 20');
  expect(paths?.area).toBe(`${paths?.line} L 100 40 L 0 40 Z`);
  expect(paths?.low).toBe(70.7);
  expect(sparkPaths([[0, 1]])).toBeUndefined();
  // A flat day stays a flat line, near the bottom.
  expect(
    sparkPaths([
      [0, 5],
      [60, 5],
    ])?.line,
  ).toBe('M 0 36 C 33.3 36 66.7 36 100 36');
});

it('lays the dial out as the design does: three quarters of a turn, lit by the mode whatever it does', () => {
  const range = { min: 50, max: 90 };
  const cool = dialPaths(71, range, 'cool');

  expect(cool.track).toBe('M 43.4 156.6 A 80 80 0 1 1 156.6 156.6');
  // 71 is just past the top, as the owner's Home Assistant card puts it.
  expect(cool.knob.x).toBeGreaterThan(DIAL.cx);
  expect(cool.knob.y).toBeLessThan(30);
  // Cool lights from the target to the end, heat from the start to the target.
  expect(cool.cool?.startsWith(`M ${cool.knob.x} ${cool.knob.y}`)).toBe(true);
  expect(cool.cool?.endsWith('156.6 156.6')).toBe(true);
  expect(cool.heat).toBeUndefined();

  const heat = dialPaths(71, range, 'heat');

  expect(heat.heat?.startsWith('M 43.4 156.6')).toBe(true);
  expect(heat.cool).toBeUndefined();

  // Heat and cool lights both ends; off, fan only and the rest light nothing.
  const both = dialPaths(71, range, 'heat_cool');

  expect([both.heat, both.cool]).toEqual([heat.heat, cool.cool]);

  for (const mode of ['off', 'fan_only', 'auto']) {
    const dial = dialPaths(71, range, mode);

    expect([dial.heat, dial.cool]).toEqual([undefined, undefined]);
  }

  expect(dialPaths(200, range, 'heat').knob).toEqual({ x: 156.6, y: 156.6 });
});

it('fits the dial to the space the title, modes and footer leave, the steps where they fit', () => {
  // Tall enough that two steps fit the open gap under the room's reading.
  expect(dialPlan({ w: 6, h: 9 }, 1, true)).toEqual({
    diameter: 428,
    steps: 'gap',
    footer: true,
  });

  // 7 by 6, where the frame's native dial had its steps over the reading: beside the dial instead.
  const wide = dialPlan({ w: 7, h: 6 }, 1, true);

  expect(wide).toMatchObject({ steps: 'sides', footer: true });
  expect(wide.diameter).toBeGreaterThan(280);

  // Narrow and tall: a row under the dial.
  expect(dialPlan({ w: 5, h: 9 }, 1, true)).toEqual({
    diameter: 348,
    steps: 'below',
    footer: true,
  });

  // Short: the footer goes before the dial drops under 200 px, but only when that helps it.
  expect(dialPlan({ w: 5, h: 4 }, 1, true)).toMatchObject({
    steps: 'sides',
    footer: false,
  });
  // At the large scale a 5 by 5 dial is held by its width, so hiding the footer wouldn't help it.
  expect(dialPlan({ w: 5, h: 5 }, 1.2, true)).toMatchObject({
    diameter: 164.8,
    footer: true,
  });
  expect(dialPlan({ w: 5, h: 4 }, 1, false).footer).toBe(false);

  // The target is 0.28 of the diameter; the words keep to their limits.
  expect(dialText(400, 1)).toMatchObject({ action: 22, now: 18 });
  expect(dialText(400, 1).target).toBeCloseTo(112);
  expect(dialText(150, 1)).toMatchObject({ action: 14, now: 13 });
  expect(dialText(150, 1).target).toBeCloseTo(42);
});
