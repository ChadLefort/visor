import type { FrameEntity } from '@visor/shared/frame';

import type { LiveEntity } from '../live';
import { deviceEntities, domainOf, type Registry } from '../registry';
import { percent } from './values';

/** What a lock's fields read from Home Assistant. */
export type LockHome = {
  entities: () => ReadonlyMap<string, LiveEntity>;
  registry: () => Registry;
};

// The sensors on its device, as Home Assistant shows them: a door sensor and a battery.
const deviceSensors = (lockId: string, registry: Registry) =>
  deviceEntities(registry, lockId, ['sensor', 'binary_sensor']).map(({ id }) => id);

/** The entities on a lock's device that its screen reads, so changes to them reach the frame. */
export const lockParts = (lockId: string, home: LockHome) => deviceSensors(lockId, home.registry());

/** A lock's battery and its door, each only when it or its device reports one. */
export const lockFields = (lockId: string, entity: LiveEntity, home: LockHome) => {
  const parts = deviceSensors(lockId, home.registry()).flatMap((id) => {
    const part = home.entities().get(id);

    return part ? [{ id, ...part }] : [];
  });

  const battery =
    percent(entity.attributes.battery_level) ??
    parts
      .filter(
        ({ id, attributes }) => domainOf(id) === 'sensor' && attributes.device_class === 'battery',
      )
      .map(({ state }) => percent(state))
      .find((value) => value !== undefined);

  const door = parts.find(
    ({ id, attributes, state }) =>
      domainOf(id) === 'binary_sensor' &&
      attributes.device_class === 'door' &&
      (state === 'on' || state === 'off'),
  );

  const fields: Partial<FrameEntity> = {
    ...(battery === undefined ? {} : { battery }),
    ...(door ? { doorOpen: door.state === 'on' } : {}),
  };

  return fields;
};
