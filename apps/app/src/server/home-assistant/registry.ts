import { looseList, ObjectOrEmptySchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { text } from './socket';

export type RegistryEntity = {
  id: string;
  device?: string;
  area?: string;
  platform?: string;
  /** Its name in the registry, set by the owner, and the name its integration gave it. */
  name?: string;
  originalName?: string;
  /** Whether its name is its own under its device's, like "Battery" on "Front door lock". */
  hasEntityName: boolean;
  disabled: boolean;
  hidden: boolean;
  category?: string;
  translationKey?: string;
  icon?: string;
  options: Record<string, unknown>;
};

export type RegistryDevice = {
  id: string;
  /** The owner's name for it, else its own. */
  name?: string;
  area?: string;
  manufacturer?: string;
  model?: string;
  /** Its identifiers, each as JSON, to compare with another device's. */
  identifiers: string[];
};

export type Registry = {
  entities: ReadonlyMap<string, RegistryEntity>;
  devices: ReadonlyMap<string, RegistryDevice>;
  onDevice: ReadonlyMap<string, readonly RegistryEntity[]>;
};

export const EMPTY_REGISTRY: Registry = {
  entities: new Map(),
  devices: new Map(),
  onDevice: new Map(),
};

const RowsSchema = looseList(ObjectOrEmptySchema);

const trimmed = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const entityOf = (row: Record<string, unknown>, id: string): RegistryEntity => ({
  id,
  device: text(row.device_id),
  area: text(row.area_id),
  platform: text(row.platform),
  name: trimmed(row.name),
  originalName: trimmed(row.original_name),
  hasEntityName: row.has_entity_name === true,
  disabled: Boolean(row.disabled_by),
  hidden: Boolean(row.hidden_by),
  category: text(row.entity_category),
  translationKey: text(row.translation_key),
  icon: text(row.icon),
  options: z.parse(ObjectOrEmptySchema, row.options),
});

const deviceOf = (row: Record<string, unknown>, id: string): RegistryDevice => ({
  id,
  name: trimmed(row.name_by_user) ?? trimmed(row.name),
  area: text(row.area_id),
  manufacturer: text(row.manufacturer),
  model: text(row.model),
  identifiers: Array.isArray(row.identifiers)
    ? row.identifiers.map((each) => JSON.stringify(each))
    : [],
});

export const parseRegistry = (entityList: unknown, deviceList: unknown): Registry => {
  const entities = new Map<string, RegistryEntity>();
  const devices = new Map<string, RegistryDevice>();
  const onDevice = new Map<string, RegistryEntity[]>();

  for (const row of z.parse(RowsSchema, deviceList)) {
    const id = text(row.id);

    if (id) devices.set(id, deviceOf(row, id));
  }

  for (const row of z.parse(RowsSchema, entityList)) {
    const id = text(row.entity_id);

    if (!id) continue;

    const entity = entityOf(row, id);

    entities.set(id, entity);

    if (!entity.device) continue;

    const kin = onDevice.get(entity.device);

    if (kin) kin.push(entity);
    else onDevice.set(entity.device, [entity]);
  }

  return { entities, devices, onDevice };
};

export const domainOf = (entityId: string) => entityId.slice(0, entityId.indexOf('.'));

export const shownOnDevice = (
  registry: Registry,
  deviceId: string,
  domains: readonly string[],
): RegistryEntity[] =>
  (registry.onDevice.get(deviceId) ?? []).filter(
    (entity) => !entity.disabled && !entity.hidden && domains.includes(domainOf(entity.id)),
  );

export const deviceEntities = (
  registry: Registry,
  entityId: string,
  domains: readonly string[],
): RegistryEntity[] => {
  const device = registry.entities.get(entityId)?.device;

  return device
    ? shownOnDevice(registry, device, domains).filter((entity) => entity.id !== entityId)
    : [];
};
