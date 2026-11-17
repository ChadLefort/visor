import { expect, it } from 'bun:test';

import { changePortRange, portCount, portRangeProblem } from './port-range';

it('requires both port bounds instead of silently filling a permission range', () => {
  expect(changePortRange(undefined, 'min', 55000)).toEqual({ min: 55000, max: Number.NaN });
  expect(changePortRange({ min: 55000, max: 55999 }, 'max', 55020)).toEqual({
    min: 55000,
    max: 55020,
  });
  expect(changePortRange({ min: Number.NaN, max: 55999 }, 'max', Number.NaN)).toBeUndefined();
});

it('counts a port range and says what is wrong with one, for the pair as a whole', () => {
  expect(portCount({ min: 3000, max: 3999 })).toBe(1000);
  expect(portCount({ min: 3000, max: 3000 })).toBe(1);
  expect(portCount({ min: 3000, max: Number.NaN })).toBeUndefined();
  expect(portCount({ min: 4000, max: 3000 })).toBeUndefined();

  expect(portRangeProblem(undefined)).toBeUndefined();
  expect(portRangeProblem({ min: 3000, max: 3999 })).toBeUndefined();
  expect(portRangeProblem({ min: 3000, max: Number.NaN })).toBe(
    'Set the last port too, or clear both for the default range.',
  );
  expect(portRangeProblem({ min: Number.NaN, max: 3999 })).toBe(
    'Set the first port too, or clear both for the default range.',
  );
  expect(portRangeProblem({ min: 4000, max: 3999 })).toBe(
    "The first port can't be above the last.",
  );
  expect(portRangeProblem({ min: 3000, max: 4000 })).toBe('Use 1,000 ports at most.');
});
