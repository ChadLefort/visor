import type {
  FrameEntity,
  FrameEntityOption,
  FrameHomeCall,
  FrameMediaControl,
} from '@visor/shared/frame/frame';

type FrameArmMode = NonNullable<FrameEntity['armModes']>[number];

import { domainOf } from '../registry';

type Service = FrameHomeCall['service'];

type Field = keyof NonNullable<FrameHomeCall['data']>;

type Call = { takes?: readonly Field[]; feature?: number };

/**
 * One Home Assistant domain as the frame has it: what a card draws it as, and every service a frame
 * may call on it. A card offers a control only when its call is here and the entity's
 * `supported_features` include the call's bit, which is also what the server checks.
 */
type Domain = {
  kind: FrameEntityOption['kind'];
  calls: Partial<Record<Service, Call>>;
  sensitive?: (attributes: Record<string, unknown>) => boolean;
  unconfirmed?: readonly Service[];
  timed?: boolean;
};

const TOGGLES: Partial<Record<Service, Call>> = { turn_on: {}, turn_off: {}, toggle: {} };

const SENSITIVE_COVERS = new Set(['garage', 'gate', 'door']);

export const ARM_MODES = [
  ['home', 'alarm_arm_home'],
  ['away', 'alarm_arm_away'],
  ['night', 'alarm_arm_night'],
  ['vacation', 'alarm_arm_vacation'],
] as const satisfies readonly (readonly [FrameArmMode, Service])[];

export const MEDIA_CONTROLS = [
  ['seek', 'media_seek'],
  ['volume', 'volume_set'],
  ['shuffle', 'shuffle_set'],
  ['repeat', 'repeat_set'],
  ['group', 'join'],
] as const satisfies readonly (readonly [FrameMediaControl, Service])[];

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
  camera: { kind: 'camera', calls: {} },
};

export const optionKindOf = (entityId: string) => DOMAINS[domainOf(entityId)]?.kind;

export const kindOf = (entityId: string): FrameEntity['kind'] | undefined => {
  const kind = optionKindOf(entityId);

  return kind === 'camera' ? undefined : kind;
};

const supports = ({ supported_features: features }: Record<string, unknown>, bit: number) =>
  typeof features === 'number' && (features & bit) !== 0;

export const callOf = (entityId: string, service: Service) =>
  DOMAINS[domainOf(entityId)]?.calls[service];

export const allows = (entityId: string, service: Service, attributes: Record<string, unknown>) => {
  const call = callOf(entityId, service);

  return call !== undefined && (call.feature === undefined || supports(attributes, call.feature));
};

export const isSensitive = (entityId: string, attributes: Record<string, unknown>) =>
  DOMAINS[domainOf(entityId)]?.sensitive?.(attributes) ?? false;

/** Whether this call waits for the owner to agree first. Locking, arming and stopping never do. */
export const needsConfirm = (
  entityId: string,
  service: Service,
  attributes: Record<string, unknown>,
) =>
  isSensitive(entityId, attributes) && !DOMAINS[domainOf(entityId)]?.unconfirmed?.includes(service);

export const isTimed = (entityId: string) => DOMAINS[domainOf(entityId)]?.timed === true;
