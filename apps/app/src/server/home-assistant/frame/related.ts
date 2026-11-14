import type { FrameEntity } from '@visor/shared/frame';

import type { LiveEntity } from '../live';
import { deviceEntities, type Registry } from '../registry';
import { kindOf } from './domains';
import { entityName } from './entity';
import { number, percent } from './values';

/** What a card's related entities are read from. */
export type RelatedHome = {
  entities: () => ReadonlyMap<string, LiveEntity>;
  registry: () => Registry;
};

const MEMBERS = 12;

// A switch's power sensor: a sensor on its device that Home Assistant classes as power.
const powerSensor = (switchId: string, home: RelatedHome) =>
  deviceEntities(home.registry(), switchId, ['sensor'])
    .map(({ id }) => id)
    .find((id) => home.entities().get(id)?.attributes.device_class === 'power');

const sceneMembers = (entity: LiveEntity) => {
  const ids = entity.attributes.entity_id;

  return Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === 'string').slice(0, MEMBERS)
    : [];
};

const tracker = (entity: LiveEntity) => {
  const source = entity.attributes.source;

  return typeof source === 'string' && source ? source : undefined;
};

/**
 * The other entities a card reads beside its own, which its snapshot follows too: a switch's power
 * sensor, a scene's entities, a person's tracker.
 */
export const relatedIds = (entityId: string, home: RelatedHome): string[] => {
  const kind = kindOf(entityId);

  // Every change asks, so only the kinds with related entities read anything.
  if (kind !== 'switch' && kind !== 'scene' && kind !== 'person') return [];

  const entity = home.entities().get(entityId);

  if (!entity) return [];

  if (kind === 'scene') return sceneMembers(entity);

  const id = kind === 'switch' ? powerSensor(entityId, home) : tracker(entity);

  return id ? [id] : [];
};

/** What those related entities add to a card: its power, its scene's entities, its phone's battery. */
export const relatedFields = (
  entityId: string,
  entity: LiveEntity,
  home: RelatedHome,
): Partial<FrameEntity> => {
  const entities = home.entities();

  switch (kindOf(entityId)) {
    case 'switch': {
      const sensor = entities.get(powerSensor(entityId, home) ?? '');
      const value = number(sensor?.state);
      const unit = sensor?.attributes.unit_of_measurement;

      return sensor && value !== undefined && typeof unit === 'string'
        ? { power: { value, unit: unit.slice(0, 20) } }
        : {};
    }
    case 'scene': {
      const members = sceneMembers(entity).flatMap((id) => {
        const member = entities.get(id);

        return member
          ? [{ id, name: entityName(id, member.attributes), state: member.state.slice(0, 100) }]
          : [];
      });

      return members.length ? { members } : {};
    }
    case 'person': {
      const battery = percent(entities.get(tracker(entity) ?? '')?.attributes.battery_level);

      return battery === undefined ? {} : { battery };
    }
    default:
      return {};
  }
};
