import { describe, expect, test } from 'bun:test';

import { FRAME_ICON_NAMES } from '@visor/shared/frame/frame-icon-names';

import { findIcons, iconLabel } from './icon-search';

describe('findIcons', () => {
  test('finds an icon by part of its label, as "comp" finds the computer', () => {
    expect(findIcons('comp')).toEqual(['monitor']);
  });

  test('puts icons whose name or label starts with the words first', () => {
    const found = findIcons('lamp');

    expect(found.slice(0, 2)).toEqual(['lamp', 'lamp-desk']);
    expect(findIcons('bed')[0]).toBe('bed-double');
  });

  test('then icons with a word that starts with it, then any that only contain it', () => {
    // "Living room" and "every room" have the word; "Bedroom" and "Bathroom" only contain it.
    expect(findIcons('room')).toEqual(['sofa', 'layout-grid', 'bed-double', 'bath']);
    expect(findIcons('open')).toEqual(['door-open', 'lock-open']);
  });

  test('ignores case and spaces around the words', () => {
    expect(findIcons('  TV ')).toEqual(findIcons('tv'));
  });

  test('lists every icon in the picker order with nothing typed, and none for nonsense', () => {
    expect(findIcons('')).toEqual([...FRAME_ICON_NAMES]);
    expect(findIcons('zzz')).toEqual([]);
  });

  test('labels each icon with the words it is found by', () => {
    expect(iconLabel('sofa')).toBe('Living room, sofa, couch');
  });
});
