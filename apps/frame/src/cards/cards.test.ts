import { expect, it } from 'bun:test';

import { DIAL, dialPaths, dialPlan, dialText } from './dial';
import { DIAL_PLAN_CASES, DIAL_TEXT_CASES } from './dial-cases';
import { sparkPaths } from './graph';

it("draws a day's readings as a smooth curve that never overshoots, with a flat area under it", () => {
  const day = [
    [0, 70.7],
    [3600, 71.7],
    [7200, 71.2],
  ] as const;

  const paths = sparkPaths(day);

  expect(paths?.line).toBe('M 0 36 C 16.7 25.3 33.3 4 50 4 C 66.7 4 83.3 14.7 100 20');
  expect(paths?.area).toBe(`${paths?.line} L 100 40 L 0 40 Z`);
  expect(paths?.low).toBe(70.7);
  expect(sparkPaths([[0, 1]])).toBeUndefined();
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
  expect(cool.knob.x).toBeGreaterThan(DIAL.cx);
  expect(cool.knob.y).toBeLessThan(30);
  expect(cool.cool?.startsWith(`M ${cool.knob.x} ${cool.knob.y}`)).toBe(true);
  expect(cool.cool?.endsWith('156.6 156.6')).toBe(true);
  expect(cool.heat).toBeUndefined();

  const heat = dialPaths(71, range, 'heat');

  expect(heat.heat?.startsWith('M 43.4 156.6')).toBe(true);
  expect(heat.cool).toBeUndefined();

  const both = dialPaths(71, range, 'heat_cool');

  expect([both.heat, both.cool]).toEqual([heat.heat, cool.cool]);

  for (const mode of ['off', 'fan_only', 'auto']) {
    const dial = dialPaths(71, range, mode);

    expect([dial.heat, dial.cool]).toEqual([undefined, undefined]);
  }

  expect(dialPaths(200, range, 'heat').knob).toEqual({ x: 156.6, y: 156.6 });
});

const hundredths = (value: number) => Math.round(value * 100) / 100;

it('fits the dial to the space the title, modes and footer leave, the steps where they fit', () => {
  for (const { size, scale, footer, shows } of DIAL_PLAN_CASES) {
    const plan = dialPlan(size, scale, footer);

    expect({ size, scale, room: footer, ...plan, diameter: hundredths(plan.diameter) }).toEqual({
      size,
      scale,
      room: footer,
      ...shows,
    });
  }

  for (const { diameter, scale, shows } of DIAL_TEXT_CASES) {
    const text = dialText(diameter, scale);

    expect({
      diameter,
      action: hundredths(text.action),
      target: hundredths(text.target),
      now: hundredths(text.now),
    }).toEqual({ diameter, ...shows });
  }
});
