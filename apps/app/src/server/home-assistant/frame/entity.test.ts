import { describe, expect, test } from 'bun:test';

import { parseRegistry } from '../registry';
import { frameEntity, shortName } from './entity';

const light = (attributes: Record<string, unknown>, state = 'off') =>
  frameEntity('light.kitchen', { state, attributes }, undefined, undefined);

describe('a light for the frame', () => {
  test('dims when it supports any color mode beyond on and off, even while off', () => {
    expect(light({ supported_color_modes: ['brightness'] })?.dimmable).toBe(true);
    expect(light({ supported_color_modes: ['onoff', 'color_temp'] })?.dimmable).toBe(true);
    expect(light({ supported_color_modes: ['onoff'] })?.dimmable).toBe(false);
    expect(light({})?.dimmable).toBe(false);
  });

  test('keeps its brightness as a percent', () => {
    expect(
      light({ supported_color_modes: ['brightness'], brightness: 128 }, 'on')?.brightness,
    ).toBe(50);
  });
});

describe("an entity's short name", () => {
  const device = { id: 'dev-office', name: 'Office Multisensor' };

  test('is its own name when Home Assistant names it under its device', () => {
    const registry = parseRegistry(
      [
        {
          entity_id: 'sensor.a',
          device_id: 'dev-office',
          has_entity_name: true,
          original_name: 'Temperature',
        },
        {
          entity_id: 'sensor.b',
          device_id: 'dev-office',
          has_entity_name: true,
          name: 'Air',
          original_name: 'Temperature',
        },
      ],
      [device],
    );

    expect(shortName('sensor.a', 'Office Multisensor Temperature', registry)).toBe('Temperature');
    // The owner's rename in Home Assistant comes first.
    expect(shortName('sensor.b', 'Office Multisensor Air', registry)).toBe('Air');
  });

  test("is what follows the device's name in the friendly name, otherwise", () => {
    const registry = parseRegistry(
      [{ entity_id: 'sensor.c', device_id: 'dev-office' }],
      [{ ...device, name_by_user: 'Office' }],
    );

    expect(shortName('sensor.c', 'Office Humidity', registry)).toBe('Humidity');
  });

  test('is left out when neither gives a shorter one', () => {
    const registry = parseRegistry(
      [{ entity_id: 'sensor.d', device_id: 'dev-office' }, { entity_id: 'light.e' }],
      [device],
    );

    expect(shortName('sensor.d', 'Porch temperature', registry)).toBeUndefined();
    expect(shortName('light.e', 'Kitchen ceiling', registry)).toBeUndefined();
    expect(shortName('light.f', 'Unregistered', registry)).toBeUndefined();
  });
});
