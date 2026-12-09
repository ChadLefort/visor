import { expect, it } from 'bun:test';

import { DIAL, DIAL_PLAN_CASES, dialFooter, dialPaths, dialPlan } from './frame-dial';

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
});

it('names the fan mode, preset and humidity under the dial, leaving out what the thermostat lacks', () => {
  expect(dialFooter({ fanMode: 'auto_low', preset: 'away', humidity: 41.6 })).toEqual([
    'Fan auto low',
    'Away',
    '42% humidity',
  ]);
  expect(dialFooter({ humidity: 40 })).toEqual(['40% humidity']);
  expect(dialFooter({})).toEqual([]);
});
