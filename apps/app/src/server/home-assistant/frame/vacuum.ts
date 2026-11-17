import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';
import { record } from '@visor/shared/json-shape';
import { RequestError } from '@visor/shared/responses';

import type { LiveEntity } from '../live';
import {
  deviceEntities,
  domainOf,
  type Registry,
  type RegistryEntity,
  shownOnDevice,
} from '../registry';
import { mdiIcon } from './area-icons';
import { entityName, shortName } from './entity';
import type { DrawnMap } from './vacuum-map';
import { vacuumQuiet, vacuumVolume } from './vacuum-upkeep';
import { percent } from './values';

/** What a vacuum's fields and calls read from Home Assistant. */
export type VacuumHome = {
  entities: () => ReadonlyMap<string, LiveEntity>;
  areas: () => ReadonlyMap<string, string>;
  registry: () => Registry;
};

const LIMITS = { rooms: 40, routines: 8, choices: 6, options: 20 };

// Its device's other entities the frame uses, the ones Home Assistant shows: buttons, selects and
// sensors.
const deviceRows = (vacuumId: string, registry: Registry) =>
  deviceEntities(registry, vacuumId, ['button', 'select', 'sensor']);

/**
 * The vacuum's map image: an image with calibration points on its device, or on a device that
 * shares the vacuum's identifier, as Roborock's custom map integration makes one.
 */
export const vacuumMapImage = (vacuumId: string, home: Omit<VacuumHome, 'areas'>) => {
  const registry = home.registry();
  const deviceId = registry.entities.get(vacuumId)?.device;

  if (!deviceId) return undefined;

  const own = registry.devices.get(deviceId)?.identifiers ?? [];

  const devices = [...registry.devices.values()].filter(
    (device) => device.id === deviceId || device.identifiers.some((each) => own.includes(each)),
  );

  return devices
    .flatMap((device) => shownOnDevice(registry, device.id, ['image']))
    .map((entity) => entity.id)
    .find((id) => Array.isArray(home.entities().get(id)?.attributes.calibration_points));
};

/** Each mapped room's number, like 12 for segment `0_12`, to the Home Assistant area it cleans. */
export const roomAreas = (vacuumId: string, registry: Registry) =>
  new Map(
    areaMappingEntries(vacuumId, registry).flatMap(([area, segments]) =>
      segments.map((segment) => [Number(segment.split('_').at(-1)), area] as const),
    ),
  );

/** The entities on a vacuum's device that its card reads, so changes to them reach the frame. */
export const vacuumParts = (vacuumId: string, home: Omit<VacuumHome, 'areas'>) => [
  ...deviceRows(vacuumId, home.registry()).map(({ id }) => id),
  ...[vacuumMapImage(vacuumId, home) ?? []].flat(),
];

const label = (entityId: string, entity: LiveEntity, registry: Registry) => {
  const name = entityName(entityId, entity.attributes);

  return shortName(entityId, name, registry) ?? name;
};

// Buttons with no category are the device's everyday ones, like a Roborock's saved routines;
// resets and the like are config.
const routines = (rows: RegistryEntity[], home: VacuumHome) =>
  rows
    .filter((row) => domainOf(row.id) === 'button' && !row.category)
    .flatMap((row) => {
      const { id } = row;
      const entity = home.entities().get(id);

      if (!entity) return [];

      const icon = mdiIcon(entity.attributes.icon ?? row.icon);

      return [{ id, name: label(id, entity, home.registry()), ...(icon ? { icon } : {}) }];
    })
    .slice(0, LIMITS.routines);

const optionsOf = (entity: LiveEntity) =>
  Array.isArray(entity.attributes.options)
    ? entity.attributes.options.filter((item): item is string => typeof item === 'string')
    : [];

// A select that offers a real choice; one with a single option, like a lone map, is left out.
const choices = (rows: RegistryEntity[], home: VacuumHome) =>
  rows
    .filter((row) => domainOf(row.id) === 'select')
    .flatMap(({ id }) => {
      const entity = home.entities().get(id);
      const options = entity ? optionsOf(entity).slice(0, LIMITS.options) : [];

      if (!entity || options.length < 2) return [];

      return [{ id, name: label(id, entity, home.registry()), option: entity.state, options }];
    })
    .slice(0, LIMITS.choices);

// Newer integrations report the battery on its own sensor rather than on the vacuum.
const battery = (entity: LiveEntity, rows: RegistryEntity[], home: VacuumHome) =>
  percent(entity.attributes.battery_level) ??
  rows
    .map((row) => home.entities().get(row.id))
    .map((part) => (part?.attributes.device_class === 'battery' ? percent(part.state) : undefined))
    .find((value) => value !== undefined);

/** Home Assistant's mapping of the vacuum's rooms to areas, from its registry options. */
const areaMappingEntries = (vacuumId: string, registry: Registry) => {
  const options = registry.entities.get(vacuumId)?.options;

  return Object.entries(record(record(options?.vacuum).area_mapping)).map(
    ([area, segments]) =>
      [
        area,
        Array.isArray(segments)
          ? segments.filter((each): each is string => typeof each === 'string')
          : [],
      ] as const,
  );
};

const areaMapping = (vacuumId: string, registry: Registry) =>
  areaMappingEntries(vacuumId, registry).map(([area]) => area);

const rooms = (vacuumId: string, home: VacuumHome) =>
  areaMapping(vacuumId, home.registry())
    .flatMap((id) => {
      const name = home.areas().get(id);

      return name ? [{ id, name }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, LIMITS.rooms);

const speeds = (attributes: Record<string, unknown>) =>
  Array.isArray(attributes.fan_speed_list)
    ? attributes.fan_speed_list.filter((item): item is string => typeof item === 'string')
    : undefined;

/** A vacuum's battery, suction, rooms, routines and choices, each only when it has them. */
export const vacuumFields = (
  vacuumId: string,
  entity: LiveEntity,
  home: VacuumHome,
): Partial<FrameEntity> => {
  const rows = deviceRows(vacuumId, home.registry());
  const fanSpeed = entity.attributes.fan_speed;

  const found = {
    rooms: rooms(vacuumId, home),
    routines: routines(rows, home),
    choices: choices(rows, home),
  };

  const map = vacuumMapImage(vacuumId, home);

  const fields = {
    battery: battery(entity, rows, home),
    mapVersion: map ? home.entities().get(map)?.state.slice(0, 80) : undefined,
    fanSpeed: typeof fanSpeed === 'string' && fanSpeed ? fanSpeed : undefined,
    fanSpeeds: speeds(entity.attributes)?.slice(0, LIMITS.options),
    ...found,
  };

  // Unset fields and empty lists are left out, as every frame entity's are.
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) => value !== undefined && !(Array.isArray(value) && !value.length),
    ),
  );
};

const invalid = (message: string) => new RequestError('invalid-request', message);

/**
 * The rectangle a frame drew on a vacuum's map, in its cells, as Roborock's zoned cleaning takes it:
 * the corners in the vacuum's millimetres, lowest first, cleaned once.
 */
export const vacuumZoneCall = ({ entity, data = {} }: FrameHomeCall, drawn: DrawnMap) => {
  if (!drawn.map.zones) throw invalid("This vacuum can't clean a drawn area.");

  if (!data.zone) throw invalid('Draw the area to clean.');

  const [x1, y1, x2, y2] = data.zone;

  if (Math.max(x1, x2) > drawn.map.width || Math.max(y1, y2) > drawn.map.height)
    throw invalid('Draw the area on the map.');

  const a = drawn.toVacuum(x1, y1);
  const b = drawn.toVacuum(x2, y2);

  return {
    domain: 'roborock',
    service: 'set_vacuum_zoned_cleaning',
    entity,
    data: {
      x1: Math.round(Math.min(a.x, b.x)),
      y1: Math.round(Math.min(a.y, b.y)),
      x2: Math.round(Math.max(a.x, b.x)),
      y2: Math.round(Math.max(a.y, b.y)),
      repeats: 0,
    },
  };
};

/**
 * The Home Assistant call a vacuum card's request becomes, on the vacuum or one of its parts, once
 * `checkCall` has found a vacuum takes it.
 */
export const vacuumServiceCall = (
  { entity: vacuumId, service, data = {} }: FrameHomeCall,
  home: VacuumHome,
) => {
  const vacuum = home.entities().get(vacuumId);
  const fields = vacuum ? vacuumFields(vacuumId, vacuum, home) : {};

  switch (service) {
    case 'set_fan_speed':
      if (!data.mode || !fields.fanSpeeds?.includes(data.mode))
        throw invalid('Choose one of its suction levels.');

      return { domain: 'vacuum', service, entity: vacuumId, data: { fan_speed: data.mode } };
    case 'clean_area':
      if (!data.areas?.every((area) => fields.rooms?.some((room) => room.id === area)))
        throw invalid('Choose rooms Home Assistant maps for it.');

      return {
        domain: 'vacuum',
        service,
        entity: vacuumId,
        data: { cleaning_area_id: data.areas },
      };
    case 'press':
      if (!fields.routines?.some((routine) => routine.id === data.part))
        throw invalid('Choose one of its routines.');

      return { domain: 'button', service, entity: String(data.part), data: {} };
    case 'select_option': {
      const choice = fields.choices?.find((each) => each.id === data.part);

      if (!choice || !data.mode || !choice.options.includes(data.mode))
        throw invalid('Choose one of its options.');

      return { domain: 'select', service, entity: choice.id, data: { option: data.mode } };
    }
    case 'turn_on':
    case 'turn_off': {
      const quiet = vacuumQuiet(vacuumId, home);

      if (!quiet || quiet.id !== data.part) throw invalid('Only its Do Not Disturb switches.');

      return { domain: 'switch', service, entity: quiet.id, data: {} };
    }
    case 'set_value': {
      const volume = vacuumVolume(vacuumId, home);
      const { value } = data;

      if (!volume || volume.id !== data.part || value === undefined)
        throw invalid('Only its volume takes a value.');

      if (value < volume.min || value > volume.max)
        throw invalid(`Choose a volume from ${volume.min} to ${volume.max}.`);

      return { domain: 'number', service, entity: volume.id, data: { value } };
    }
    default:
      return { domain: 'vacuum', service, entity: vacuumId, data: {} };
  }
};
