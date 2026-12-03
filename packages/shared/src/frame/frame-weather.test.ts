import { expect, it } from 'bun:test';

import { backdropFor, backdropParts, FRAME_BACKDROP_ART } from './frame-weather';

it('turns clear and partly cloudy skies to night ones after dark, the rest as they are', () => {
  expect(backdropFor('sunny', false)).toBe(FRAME_BACKDROP_ART['clear-day']);
  expect(backdropFor('sunny', true)).toBe(FRAME_BACKDROP_ART['clear-night']);
  expect(backdropFor('partlycloudy', true)).toBe(FRAME_BACKDROP_ART['partly-cloudy-night']);
  expect(backdropFor('rainy', true)).toBe(FRAME_BACKDROP_ART.rain);
  expect(backdropFor('windy', false)).toBe(FRAME_BACKDROP_ART.cloudy);
  expect(backdropFor('hail', false)).toBe(FRAME_BACKDROP_ART.snow);
});

it('draws the ground apart from the shapes, across the whole sky', () => {
  const { shapes, ground } = backdropParts(FRAME_BACKDROP_ART['clear-day']);

  expect(ground).toHaveLength(1);
  expect(shapes).toHaveLength(2);
  expect(backdropParts(FRAME_BACKDROP_ART.rain).ground).toHaveLength(0);
});
