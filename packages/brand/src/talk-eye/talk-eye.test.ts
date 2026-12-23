import { expect, test } from 'bun:test';

import { talkDotLight, talkDots } from './talk-dots';
import { breathAt, talkEye } from './talk-eye';
import type { TalkPhase } from './talk-eye';
import cases from './talk-eye.fixtures.json';

const frames = (
  eye: ReturnType<typeof talkEye>,
  phase: TalkPhase,
  level: number,
  count: number,
  from = 100,
) =>
  Array.from({ length: count }, (_, frame) => {
    eye.step(phase, level, from + frame / 30);

    return { ...eye.gaze, glow: eye.glow };
  });

test('the eye moves through the phases as the phone and the wall frame do', () => {
  const eye = talkEye();
  let frame = 0;

  for (const { phase, level, frames: count, x, y, lid, glow } of cases.steps) {
    for (let step = 0; step < count; step++) {
      eye.step(phase as TalkPhase, level, cases.start + frame++ / cases.fps);
    }

    expect(eye.gaze.x).toBeCloseTo(x, 6);
    expect(eye.gaze.y).toBeCloseTo(y, 6);
    expect(eye.lid).toBeCloseTo(lid, 6);
    expect(eye.glow).toBeCloseTo(glow, 6);
  }
});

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

test('no phase change makes the eye jump', () => {
  const eye = talkEye();

  const seen = (['calm', 'listening', 'thinking', 'speaking', 'still'] as const).flatMap(
    (phase, index) => frames(eye, phase, 0.8, 60, 100 + index * 2),
  );

  for (const [index, at] of seen.entries()) {
    const before = seen[index - 1] ?? at;

    expect(Math.hypot(at.x - before.x, at.y - before.y)).toBeLessThan(0.3);
  }
});

test('thinking looks to both sides, and listening stays close to you', () => {
  const across = frames(talkEye(), 'thinking', 0, 90).map(({ x }) => x);
  const heard = frames(talkEye(), 'listening', 0, 300).map(({ x, y }) => Math.hypot(x, y));

  expect(Math.min(...across)).toBeLessThan(-0.6);
  expect(Math.max(...across)).toBeGreaterThan(0.6);
  expect(Math.max(...heard)).toBeLessThan(0.4);
});

test('the breath a frame shows in place of a voice stays a level', () => {
  for (let t = 0; t < 30; t += 0.05) {
    expect(breathAt(2.6, t)).toBeGreaterThanOrEqual(0);
    expect(breathAt(2.6, t)).toBeLessThanOrEqual(1);
  }
});
