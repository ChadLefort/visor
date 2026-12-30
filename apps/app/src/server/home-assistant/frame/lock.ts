import type { FrameEntity } from '@visor/frame-shared/wire/frame';

import type { HomeEntities, LiveEntity } from '../live';
import { deviceEntities, domainOf } from '../registry';
import { percent } from './values';

export const lockParts = (lockId: string, { registry }: HomeEntities) =>
  deviceEntities(registry(), lockId, ['sensor', 'binary_sensor']).map(({ id }) => id);

export const lockFields = (lockId: string, entity: LiveEntity, home: HomeEntities) => {
  const parts = lockParts(lockId, home).flatMap((id) => {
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
