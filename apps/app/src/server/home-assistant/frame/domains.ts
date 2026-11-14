import type {
  FrameEntity,
  FrameEntityOption,
  FrameHomeCall,
  FrameMediaControl,
} from '@visor/shared/frame';

type FrameArmMode = NonNullable<FrameEntity['armModes']>[number];

import { domainOf } from '../registry';

type Service = FrameHomeCall['service'];

type Field = keyof NonNullable<FrameHomeCall['data']>;

/** A service a frame may call: the data fields it takes, and the feature bit it needs, if any. */
type Call = { takes?: readonly Field[]; feature?: number };

/**
 * One Home Assistant domain as the frame has it: what a card draws it as, and every service a frame
 * may call on it. A card offers a control only when its call is here and the entity's
 * `supported_features` include the call's bit, which is also what the server checks.
 */
type Domain = {
  kind: FrameEntityOption['kind'];
  calls: Partial<Record<Service, Call>>;
  /** Whether a change to it, but for `unconfirmed`, waits for the owner to agree. */
  sensitive?: (attributes: Record<string, unknown>) => boolean;
  unconfirmed?: readonly Service[];
  /** Whether its sheet says how long it's been as it is. */
  timed?: boolean;
};

const TOGGLES: Partial<Record<Service, Call>> = { turn_on: {}, turn_off: {}, toggle: {} };

const SENSITIVE_COVERS = new Set(['garage', 'gate', 'door']);

/** The alarm service each way to arm calls. */
export const ARM_MODES = [
  ['home', 'alarm_arm_home'],
  ['away', 'alarm_arm_away'],
  ['night', 'alarm_arm_night'],
  ['vacation', 'alarm_arm_vacation'],
] as const satisfies readonly (readonly [FrameArmMode, Service])[];

/** The media service each of a speaker's controls calls. */
export const MEDIA_CONTROLS = [
  ['seek', 'media_seek'],
  ['volume', 'volume_set'],
  ['shuffle', 'shuffle_set'],
  ['repeat', 'repeat_set'],
  ['group', 'join'],
] as const satisfies readonly (readonly [FrameMediaControl, Service])[];

// Home Assistant's feature bits are each domain's own; these are the ones the frame's calls need.
const DOMAINS: Partial<Record<string, Domain>> = {
  light: { kind: 'light', calls: { ...TOGGLES, turn_on: { takes: ['brightness', 'colorTemp'] } } },
  switch: { kind: 'switch', calls: TOGGLES, timed: true },
  input_boolean: { kind: 'switch', calls: TOGGLES, timed: true },
  fan: {
    kind: 'fan',
    calls: {
      ...TOGGLES,
      set_percentage: { takes: ['percentage'], feature: 1 },
      oscillate: { takes: ['oscillating'], feature: 2 },
      set_direction: { takes: ['mode'], feature: 4 },
      set_preset_mode: { takes: ['mode'], feature: 8 },
    },
  },
  climate: {
    kind: 'climate',
    calls: {
      set_temperature: { takes: ['temperature'] },
      set_hvac_mode: { takes: ['mode'] },
      set_fan_mode: { takes: ['mode'] },
      set_preset_mode: { takes: ['mode'] },
    },
  },
  lock: {
    kind: 'lock',
    calls: { lock: {}, unlock: {} },
    sensitive: () => true,
    unconfirmed: ['lock'],
  },
  cover: {
    kind: 'cover',
    calls: {
      open_cover: {},
      close_cover: {},
      stop_cover: { feature: 8 },
      set_cover_position: { takes: ['position'], feature: 4 },
      set_cover_tilt_position: { takes: ['position'], feature: 128 },
    },
    // Covers that let people in: garages, gates and doors.
    sensitive: (attributes) => SENSITIVE_COVERS.has(String(attributes.device_class)),
    unconfirmed: ['stop_cover'],
    timed: true,
  },
  media_player: {
    kind: 'media',
    calls: {
      ...TOGGLES,
      media_play_pause: {},
      media_next_track: {},
      media_previous_track: {},
      volume_set: { takes: ['volume'], feature: 4 },
      media_seek: { takes: ['position'], feature: 2 },
      shuffle_set: { takes: ['shuffle'], feature: 32_768 },
      repeat_set: { takes: ['mode'], feature: 262_144 },
      join: { takes: ['members'], feature: 524_288 },
      unjoin: { feature: 524_288 },
    },
  },
  scene: { kind: 'scene', calls: { turn_on: {} } },
  sensor: { kind: 'sensor', calls: {} },
  binary_sensor: { kind: 'binary_sensor', calls: {}, timed: true },
  // A vacuum's calls reach its device's buttons, selects, switches and numbers through `part`.
  vacuum: {
    kind: 'vacuum',
    calls: {
      start: {},
      pause: {},
      stop: {},
      return_to_base: {},
      locate: {},
      set_fan_speed: { takes: ['mode'] },
      clean_area: { takes: ['areas'] },
      clean_zone: { takes: ['zone'] },
      press: { takes: ['part'] },
      select_option: { takes: ['part', 'mode'] },
      turn_on: { takes: ['part'] },
      turn_off: { takes: ['part'] },
      set_value: { takes: ['part', 'value'] },
    },
  },
  alarm_control_panel: {
    kind: 'alarm',
    calls: {
      alarm_arm_home: { takes: ['code'], feature: 1 },
      alarm_arm_away: { takes: ['code'], feature: 2 },
      alarm_arm_night: { takes: ['code'], feature: 4 },
      alarm_arm_vacation: { takes: ['code'], feature: 32 },
      alarm_disarm: { takes: ['code'] },
    },
    sensitive: () => true,
    unconfirmed: ARM_MODES.map(([, service]) => service),
    timed: true,
  },
  person: { kind: 'person', calls: {}, timed: true },
  // Not a Home tile, but a camera card shows one.
  camera: { kind: 'camera', calls: {} },
};

/** What the picker offers an entity as, or undefined for a domain the frame can't show. */
export const optionKindOf = (entityId: string) => DOMAINS[domainOf(entityId)]?.kind;

/** What a Home tile draws an entity as, or undefined for a domain it can't show. */
export const kindOf = (entityId: string): FrameEntity['kind'] | undefined => {
  const kind = optionKindOf(entityId);

  return kind === 'camera' ? undefined : kind;
};

/** Whether the entity's `supported_features` include `bit`. */
const supports = ({ supported_features: features }: Record<string, unknown>, bit: number) =>
  typeof features === 'number' && (features & bit) !== 0;

/** The call's place in the table, when the entity's domain takes `service` at all. */
export const callOf = (entityId: string, service: Service) =>
  DOMAINS[domainOf(entityId)]?.calls[service];

/** Whether a frame may call `service` on the entity: its domain takes it, and it says it can. */
export const allows = (entityId: string, service: Service, attributes: Record<string, unknown>) => {
  const call = callOf(entityId, service);

  return call !== undefined && (call.feature === undefined || supports(attributes, call.feature));
};

/** Locks, alarms and covers that let people in: changing them asks first. */
export const isSensitive = (entityId: string, attributes: Record<string, unknown>) =>
  DOMAINS[domainOf(entityId)]?.sensitive?.(attributes) ?? false;

/** Whether this call waits for the owner to agree first. Locking, arming and stopping never do. */
export const needsConfirm = (
  entityId: string,
  service: Service,
  attributes: Record<string, unknown>,
) =>
  isSensitive(entityId, attributes) && !DOMAINS[domainOf(entityId)]?.unconfirmed?.includes(service);

/** Whether the entity's sheet says how long it's been as it is. */
export const isTimed = (entityId: string) => DOMAINS[domainOf(entityId)]?.timed === true;
