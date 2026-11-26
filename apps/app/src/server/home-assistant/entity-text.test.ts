import { describe, expect, test } from 'bun:test';

import { changedLine, entityLine, homeUnits, localTimes } from './entity-text';

const CHICAGO = homeUnits({
  time_zone: 'America/Chicago',
  language: 'en',
  unit_system: { temperature: '°F' },
});

describe('entity text', () => {
  test("times read in the home's time zone", () => {
    expect(localTimes('"next_rising": "2026-11-26T17:46:00+00:00"', CHICAGO)).toMatch(
      /"next_rising": "Thu, Nov 26\D+11:46\sAM"/,
    );
    expect(
      entityLine(
        {
          entity_id: 'sensor.last_motion',
          state: '2026-11-26T17:46:00.123Z',
          attributes: { friendly_name: 'Last motion', device_class: 'timestamp' },
        },
        CHICAGO,
      ),
    ).toMatch(/^Last motion: Thu, Nov 26\D+11:46\sAM \[sensor\.last_motion\]$/);
  });

  test("temperatures carry the home's units", () => {
    expect(
      entityLine(
        {
          entity_id: 'climate.hallway',
          state: 'heat',
          attributes: { friendly_name: 'Hallway', current_temperature: 70, temperature: 72 },
        },
        CHICAGO,
      ),
    ).toBe('Hallway: heat, 70 °F now, set to 72 °F [climate.hallway]');
    expect(
      changedLine(
        {
          entity_id: 'climate.hallway',
          state: 'heat_cool',
          attributes: { friendly_name: 'Hallway', target_temp_low: 68, target_temp_high: 74 },
        },
        CHICAGO,
      ),
    ).toBe('Hallway: heat_cool, set to 68 to 74 °F');
    expect(
      changedLine(
        {
          entity_id: 'sensor.porch',
          state: '21.5',
          attributes: { friendly_name: 'Porch temperature', unit_of_measurement: '°C' },
        },
        CHICAGO,
      ),
    ).toBe('Porch temperature: 21.5 °C');
    expect(
      changedLine(
        {
          entity_id: 'weather.home',
          state: 'sunny',
          attributes: { friendly_name: 'Home', temperature: 41, temperature_unit: '°F' },
        },
        CHICAGO,
      ),
    ).toBe('Home: sunny, 41 °F');
  });

  test('a change names the thing, not its id', () => {
    expect(
      changedLine(
        {
          entity_id: 'light.bedroom_lamp',
          state: 'on',
          attributes: { friendly_name: 'Bedroom lamp' },
        },
        CHICAGO,
      ),
    ).toBe('Bedroom lamp: on');
  });
});
