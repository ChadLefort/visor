import { expect, test } from 'bun:test';

import { talkDotLight, talkDots } from './talk-dots';
import cases from './talk-eye.fixtures.json';

test('a louder voice lights more dots around the eye', () => {
  const { cells, radius, reach, count, every, shown } = cases.dots;
  const dots = talkDots(cells, radius, reach);

  expect(dots).toHaveLength(count);

  for (const [index, { quiet, loud, ...dot }] of shown.entries()) {
    const drawn = dots[index * every];

    if (!drawn) throw new Error('a dot is missing');

    expect(drawn).toMatchObject({ x: dot.x, y: dot.y });
    expect(drawn.needs).toBeCloseTo(dot.needs, 6);
    expect(drawn.strength).toBeCloseTo(dot.strength, 6);
    expect(talkDotLight(drawn, 0.4)).toBeCloseTo(quiet, 6);
    expect(talkDotLight(drawn, 1)).toBeCloseTo(loud, 6);
  }

  const lit = (glow: number) => dots.filter((dot) => talkDotLight(dot, glow) > 0).length;

  expect(lit(1)).toBeGreaterThan(lit(0.4) * 1.5);
});
