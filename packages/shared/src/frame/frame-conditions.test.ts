import { expect, test } from 'bun:test';

import { FRAME_CONDITIONS, FRAME_SUN_CASES, frameCondition, sunDown } from './frame-conditions';
import { FRAME_WEATHER_GLYPHS } from './frame-weather-glyphs';

test("names every Home Assistant condition and draws it with a weather icon there's a shape for", () => {
  expect(Object.keys(FRAME_CONDITIONS).sort()).toEqual(
    [
      'clear-night',
      'cloudy',
      'exceptional',
      'fog',
      'hail',
      'lightning',
      'lightning-rainy',
      'partlycloudy',
      'pouring',
      'rainy',
      'snowy',
      'snowy-rainy',
      'sunny',
      'windy',
      'windy-variant',
    ].sort(),
  );

  for (const { icon } of Object.values(FRAME_CONDITIONS)) {
    expect(FRAME_WEATHER_GLYPHS[icon]).toBeDefined();
  }

  expect(frameCondition('meteor-shower')).toMatchObject({
    label: 'Weather',
    words: 'meteor shower',
    backdrop: 'cloudy',
  });
});

test("tells night from Home Assistant's next sunrise and sunset", () => {
  for (const { name, sunrise, sunset, now, down } of FRAME_SUN_CASES) {
    expect({
      name,
      down: sunDown(new Date(sunrise).toISOString(), new Date(sunset).toISOString(), now),
    }).toEqual({
      name,
      down,
    });
  }

  expect(sunDown(undefined, '2026-11-12T22:00:00Z', 0)).toBe(false);
  expect(sunDown('not a time', '2026-11-12T22:00:00Z', 0)).toBe(false);
});
