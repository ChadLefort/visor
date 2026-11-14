import { expect, test } from 'bun:test';

import { deviceEntities, parseRegistry } from './registry';

const REGISTRY = parseRegistry(
  [
    { entity_id: 'lock.front', device_id: 'dev-lock' },
    { entity_id: 'sensor.front_battery', device_id: 'dev-lock' },
    { entity_id: 'binary_sensor.front_door', device_id: 'dev-lock' },
    // Hidden or disabled, Home Assistant doesn't show it, so neither does the frame.
    { entity_id: 'sensor.front_signal', device_id: 'dev-lock', hidden_by: 'integration' },
    { entity_id: 'sensor.front_firmware', device_id: 'dev-lock', disabled_by: 'user' },
    { entity_id: 'button.front_reboot', device_id: 'dev-lock' },
    { entity_id: 'sensor.porch', device_id: 'dev-porch' },
    { entity_id: 'sensor.loose' },
    // Rows Home Assistant would never send are skipped, not guessed at.
    { device_id: 'dev-lock' },
    'not a row',
  ],
  [
    {
      id: 'dev-lock',
      name: ' Front lock ',
      name_by_user: 'Front door',
      identifiers: [['zwave', 7]],
    },
  ],
);

test("an entity's device mates are the shown, enabled ones in the domains asked for", () => {
  expect(
    deviceEntities(REGISTRY, 'lock.front', ['sensor', 'binary_sensor']).map(({ id }) => id),
  ).toEqual(['sensor.front_battery', 'binary_sensor.front_door']);

  // Never itself, and none for an entity on no device or not in the registry at all.
  expect(deviceEntities(REGISTRY, 'lock.front', ['lock'])).toEqual([]);
  expect(deviceEntities(REGISTRY, 'sensor.loose', ['sensor'])).toEqual([]);
  expect(deviceEntities(REGISTRY, 'sensor.unknown', ['sensor'])).toEqual([]);
});

test('rows are read once into what the frame and the rings use', () => {
  expect(REGISTRY.entities.size).toBe(8);
  expect(REGISTRY.entities.get('sensor.front_signal')).toMatchObject({
    device: 'dev-lock',
    hidden: true,
    disabled: false,
  });
  // The owner's name for a device comes first.
  expect(REGISTRY.devices.get('dev-lock')).toMatchObject({
    name: 'Front door',
    identifiers: ['["zwave",7]'],
  });
  expect(parseRegistry('not a list', undefined).entities.size).toBe(0);
});
