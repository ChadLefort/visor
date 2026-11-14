import { FRAME_LIMITS, type FrameEntity } from '@visor/shared/frame';

import type { LiveEntity } from '../live';
import type { Registry } from '../registry';
import { allows, ARM_MODES, isSensitive, isTimed, kindOf, MEDIA_CONTROLS } from './domains';
import { number } from './values';

type FrameEntityKind = FrameEntity['kind'];

const LISTED = 30;

const word = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

const clip = (value: unknown) => word(value)?.slice(0, FRAME_LIMITS.title);

const words = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').slice(0, LISTED)
    : undefined;

export const entityName = (entityId: string, attributes: Record<string, unknown>) =>
  clip(attributes.friendly_name) ?? entityId.slice(entityId.indexOf('.') + 1);

const rgb = (value: unknown): [number, number, number] | undefined => {
  if (!Array.isArray(value) || value.length !== 3) return undefined;

  const [red, green, blue] = value.map(number);

  return red === undefined || green === undefined || blue === undefined
    ? undefined
    : [red, green, blue];
};

// Home Assistant's brightness runs 0 to 255; the frame shows a percent.
const brightnessPercent = (value: unknown) => {
  const brightness = number(value);

  return brightness === undefined ? undefined : Math.round((brightness / 255) * 100);
};

// A light dims when it supports any color mode beyond on and off, whether it's on or not.
const dimmable = (modes: unknown) =>
  Array.isArray(modes) && modes.some((mode) => typeof mode === 'string' && mode !== 'onoff');

// A cover's fields: a position or tilt only when it both reports it and can be moved to it.
const coverFields = (id: string, attributes: Record<string, unknown>): Partial<FrameEntity> => ({
  deviceClass: word(attributes.device_class),
  canStop: allows(id, 'stop_cover', attributes),
  position: allows(id, 'set_cover_position', attributes)
    ? number(attributes.current_position)
    : undefined,
  tilt: allows(id, 'set_cover_tilt_position', attributes)
    ? number(attributes.current_tilt_position)
    : undefined,
});

// How many speeds a fan has, from the step between them: 25 means four.
const speedCount = (step: unknown) => {
  const value = number(step);

  return value && value > 0 ? Math.min(100, Math.max(1, Math.round(100 / value))) : 100;
};

const direction = (value: unknown) =>
  value === 'forward' || value === 'reverse' ? value : undefined;

// Each only when the fan says it can, so a plain fan is just a switch.
const fanFields = (id: string, attributes: Record<string, unknown>): Partial<FrameEntity> => {
  const speeds = allows(id, 'set_percentage', attributes);

  const preset = allows(id, 'set_preset_mode', attributes)
    ? words(attributes.preset_modes)
    : undefined;

  return {
    percentage: speeds ? (number(attributes.percentage) ?? 0) : undefined,
    speeds: speeds ? speedCount(attributes.percentage_step) : undefined,
    oscillating:
      allows(id, 'oscillate', attributes) && typeof attributes.oscillating === 'boolean'
        ? attributes.oscillating
        : undefined,
    direction: allows(id, 'set_direction', attributes)
      ? direction(attributes.direction)
      : undefined,
    preset: preset?.length ? word(attributes.preset_mode) : undefined,
    presets: preset?.length ? preset : undefined,
  };
};

const lightFields = (attributes: Record<string, unknown>): Partial<FrameEntity> => ({
  dimmable: dimmable(attributes.supported_color_modes),
  brightness: brightnessPercent(attributes.brightness),
  colorTemp: number(attributes.color_temp_kelvin),
  minColorTemp: number(attributes.min_color_temp_kelvin),
  maxColorTemp: number(attributes.max_color_temp_kelvin),
  rgb: rgb(attributes.rgb_color),
});

const climateFields = (
  attributes: Record<string, unknown>,
  unit: string | undefined,
): Partial<FrameEntity> => ({
  current: number(attributes.current_temperature),
  target: number(attributes.temperature),
  unit,
  humidity: number(attributes.current_humidity),
  hvacAction: word(attributes.hvac_action),
  hvacModes: words(attributes.hvac_modes),
  fanMode: word(attributes.fan_mode),
  fanModes: words(attributes.fan_modes),
  preset: word(attributes.preset_mode),
  presets: words(attributes.preset_modes),
});

const REPEATS = new Set(['off', 'all', 'one']);

// What a speaker's view may change, each control only when its call is allowed.
const mediaControls = (id: string, attributes: Record<string, unknown>) =>
  typeof attributes.supported_features === 'number'
    ? MEDIA_CONTROLS.filter(([, service]) => allows(id, service, attributes)).map(
        ([control]) => control,
      )
    : undefined;

// The picture's own URL carries a token, so the frame gets only a version that changes with it.
const artVersion = (picture: unknown) => {
  const url = word(picture);

  return url ? Bun.hash(url).toString(36) : undefined;
};

const instant = (value: unknown) => {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;

  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
};

const mediaFields = (id: string, attributes: Record<string, unknown>): Partial<FrameEntity> => {
  const volume = number(attributes.volume_level);
  const repeat = word(attributes.repeat);

  return {
    mediaTitle: clip(attributes.media_title),
    mediaArtist: clip(attributes.media_artist),
    mediaAlbum: clip(attributes.media_album_name),
    mediaDuration: number(attributes.media_duration),
    mediaPosition: number(attributes.media_position),
    mediaPositionAt: instant(attributes.media_position_updated_at),
    mediaSource: clip(attributes.app_name) ?? clip(attributes.source),
    mediaArt: artVersion(attributes.entity_picture),
    volume: volume === undefined ? undefined : Math.round(volume * 100),
    muted: typeof attributes.is_volume_muted === 'boolean' ? attributes.is_volume_muted : undefined,
    shuffle: typeof attributes.shuffle === 'boolean' ? attributes.shuffle : undefined,
    repeat: repeat && REPEATS.has(repeat) ? (repeat as FrameEntity['repeat']) : undefined,
    groupMembers: words(attributes.group_members)?.slice(0, 20),
    mediaControls: mediaControls(id, attributes),
  };
};

const alarmFields = (id: string, attributes: Record<string, unknown>): Partial<FrameEntity> => {
  const format = attributes.code_format;

  return {
    armModes: ARM_MODES.filter(([, service]) => allows(id, service, attributes)).map(
      ([mode]) => mode,
    ),
    code: format === 'number' || format === 'text' ? format : undefined,
    codeToArm:
      format === 'number' || format === 'text' ? attributes.code_arm_required !== false : undefined,
  };
};

const since = (entityId: string, changedAt: number | undefined) =>
  isTimed(entityId) && changedAt !== undefined ? new Date(changedAt).toISOString() : undefined;

const kindFields = (
  id: string,
  kind: FrameEntityKind,
  attributes: Record<string, unknown>,
  unit: string | undefined,
): Partial<FrameEntity> => {
  switch (kind) {
    case 'light':
      return lightFields(attributes);
    case 'climate':
      return climateFields(attributes, unit);
    case 'media':
      return mediaFields(id, attributes);
    case 'cover':
      return coverFields(id, attributes);
    case 'fan':
      return fanFields(id, attributes);
    case 'binary_sensor':
      return { deviceClass: word(attributes.device_class) };
    case 'sensor':
      return {
        unit: word(attributes.unit_of_measurement),
        deviceClass: word(attributes.device_class),
      };
    case 'alarm':
      return alarmFields(id, attributes);
    default:
      return {};
  }
};

// Unset fields are left out, so the frame's payload stays small and compares cleanly.
const present = (entity: FrameEntity): FrameEntity =>
  Object.fromEntries(
    Object.entries(entity).filter(([, value]) => value !== undefined),
  ) as FrameEntity;

/**
 * One entity as the frame draws it. `unit` is the home's temperature unit, which climate entities
 * don't carry themselves.
 */
export const frameEntity = (
  entityId: string,
  entity: LiveEntity,
  area: string | undefined,
  unit: string | undefined,
): FrameEntity | undefined => {
  const kind = kindOf(entityId);

  if (!kind) return undefined;

  return present({
    id: entityId,
    kind,
    name: entityName(entityId, entity.attributes),
    area,
    state: entity.state,
    sensitive: isSensitive(entityId, entity.attributes),
    since: since(entityId, entity.changedAt),
    ...kindFields(entityId, kind, entity.attributes, unit),
  });
};

/**
 * An entity's name without its device's, from Home Assistant's registries: its own name when it
 * names itself under its device (`has_entity_name`), else what follows the device's name in its
 * friendly name. None when neither gives a shorter one.
 */
export const shortName = (entityId: string, friendly: string, registry: Registry) => {
  const row = registry.entities.get(entityId);
  const own = row?.hasEntityName ? (row.name ?? row.originalName) : undefined;
  const deviceName = row?.device ? registry.devices.get(row.device)?.name : undefined;

  const short =
    own ??
    (deviceName && friendly.startsWith(`${deviceName} `)
      ? friendly.slice(deviceName.length + 1).trim()
      : undefined);

  return short && short !== friendly ? short : undefined;
};
