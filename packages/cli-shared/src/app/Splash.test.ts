import { expect, it } from 'bun:test';

import { splashSize } from '@visor/cli-shared/app/Splash';

it('draws the largest splash that fits with room around it, and falls back smaller', () => {
  expect(splashSize(120, 40)).toBe(40);
  expect(splashSize(80, 24)).toBe(40);
  expect(splashSize(80, 23)).toBe(32);
  expect(splashSize(30, 12)).toBe(16);
  expect(splashSize(12, 6)).toBe(8);
});
