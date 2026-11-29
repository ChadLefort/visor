import type { Page } from '@playwright/test';

export const pageBoxes = <Part extends string>(
  page: Page,
  parts: readonly Part[],
): Promise<Record<Part, number[][]>> =>
  page.evaluate(
    (selectors) =>
      Object.fromEntries(
        selectors.map((selector) => [
          selector,
          [...document.querySelectorAll(selector)].map((element) => {
            const { left, top, width, height } = element.getBoundingClientRect();

            return [left, top, width, height].map(Math.round);
          }),
        ]),
      ) as Record<Part, number[][]>,
    parts,
  );

export const settledOn = (actual: unknown, expected: unknown): unknown => {
  if (typeof actual === 'number' && typeof expected === 'number') {
    return Math.abs(actual - expected) <= 1 ? expected : actual;
  }

  if (Array.isArray(actual) && Array.isArray(expected)) {
    return actual.map((item, index) => settledOn(item, expected[index]));
  }

  if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    return Object.fromEntries(
      Object.entries(actual).map(([key, value]) => [
        key,
        settledOn(value, (expected as Record<string, unknown>)[key]),
      ]),
    );
  }

  return actual;
};
