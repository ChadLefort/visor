import { describe, expect, test } from 'bun:test';

import { mdiIcon } from './area-icons';

describe('area icons', () => {
  test('read variants as their base icon, and leave the rest out', () => {
    expect(mdiIcon('mdi:sofa-outline')).toBe('sofa');
    expect(mdiIcon('mdi:garage-variant')).toBe('car');
    expect(mdiIcon('mdi:rocket')).toBeUndefined();
    expect(mdiIcon('hass:sofa')).toBeUndefined();
    expect(mdiIcon(undefined)).toBeUndefined();
    expect(mdiIcon(42)).toBeUndefined();
  });
});
