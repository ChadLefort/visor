import { expect, test } from 'bun:test';

import {
  climateStatus,
  FRAME_CLIMATE_CASES,
  FRAME_HUMANIZE_CASES,
  FRAME_STATE_TEXT_CASES,
  humanize,
  stateWords,
} from './frame-entity-text';

test("says Home Assistant's names as words in sentence case", () => {
  for (const [name, shows] of FRAME_HUMANIZE_CASES) {
    expect({ name, shows: humanize(name) }).toEqual({ name, shows });
  }
});

test('says what a thermostat is doing first, then its mode', () => {
  for (const { name, climate, shows } of FRAME_CLIMATE_CASES) {
    expect({ name, shows: climateStatus(climate) }).toEqual({ name, shows });
  }
});

test("says an entity's state", () => {
  for (const { shows, ...entity } of FRAME_STATE_TEXT_CASES) {
    expect({ entity, shows: stateWords(entity) }).toEqual({ entity, shows });
  }
});
