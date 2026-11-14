import { describe, expect, test } from 'bun:test';

import { areaIcon, mdiIcon } from './area-icons';

describe('area icons', () => {
  test('read variants as their base icon, and leave the rest out', () => {
    expect(mdiIcon('mdi:sofa-outline')).toBe('sofa');
    expect(mdiIcon('mdi:garage-variant')).toBe('car');
    expect(mdiIcon('mdi:rocket')).toBeUndefined();
    expect(mdiIcon('hass:sofa')).toBeUndefined();
    expect(mdiIcon(undefined)).toBeUndefined();
    expect(mdiIcon(42)).toBeUndefined();
  });

  test("resolve the owner's pick first, then Home Assistant's, then none", () => {
    expect(areaIcon('lamp', 'mdi:sofa')).toBe('lamp');
    expect(areaIcon(undefined, 'mdi:sofa')).toBe('sofa');
    expect(areaIcon(undefined, 'mdi:rocket')).toBeUndefined();
    expect(areaIcon(undefined, undefined)).toBeUndefined();
  });
});
