import { expect, test } from 'bun:test';

import { newTabWalk } from './new-tab-walk';
import type { WalkStep } from './new-tab-walk';
import cases from './new-tab.fixtures.json';

const { frames, steps } = cases.walk;

test.each(steps)('$step from $from', ({ from, step, ...landing }) => {
  const here = frames.find(({ name }) => name === from);

  if (!here) throw new Error(`No frame is named ${from}.`);

  const found = newTabWalk(here, step as WalkStep, frames);

  expect(found?.name).toBe('to' in landing ? landing.to : undefined);
});
