import { describe, expect, it } from 'bun:test';

import { getScrollTarget } from '@visor/cli-shared/hooks/useScrollNavigation';

describe('getScrollTarget', () => {
  it('scrolls up when the item starts above the viewport', () => {
    expect(
      getScrollTarget({ itemTop: 4, itemBottom: 6, viewportTop: 10, viewportHeight: 20 }),
    ).toBe(4);
  });

  it('scrolls down when the item ends below the viewport', () => {
    expect(
      getScrollTarget({ itemTop: 28, itemBottom: 35, viewportTop: 10, viewportHeight: 20 }),
    ).toBe(15);
  });

  it('does not scroll when the item is fully visible', () => {
    expect(
      getScrollTarget({ itemTop: 12, itemBottom: 20, viewportTop: 10, viewportHeight: 20 }),
    ).toBeNull();
  });

  it('does not return a negative scroll target', () => {
    expect(getScrollTarget({ itemTop: 0, itemBottom: 8, viewportTop: 0, viewportHeight: 5 })).toBe(
      3,
    );
  });
});
