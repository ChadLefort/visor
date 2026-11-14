import { randomBytes } from 'node:crypto';

import type { FrameCallResult, FrameHomeCall } from '@visor/shared/frame';
import { RequestError } from '@visor/shared/responses';

import type { HomeServiceCall } from '../client';
import type { LiveEntity } from '../live';
import { domainOf } from '../registry';
import { allows, callOf } from './domains';
import { entityName } from './entity';
import { mediaData } from './media';

type Service = FrameHomeCall['service'];

type Data = NonNullable<FrameHomeCall['data']>;

const invalid = (message: string) => new RequestError('invalid-request', message);

const listed = (attributes: Record<string, unknown>, key: string, value: string | undefined) =>
  value !== undefined && Array.isArray(attributes[key]) && attributes[key].includes(value);

const limit = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

// Within what the thermostat itself accepts, in the home's own unit.
const targetTemperature = (
  temperature: number | undefined,
  attributes: Record<string, unknown>,
) => {
  if (temperature === undefined) throw invalid('Send the temperature to set.');

  const min = limit(attributes.min_temp);
  const max = limit(attributes.max_temp);

  if ((min !== undefined && temperature < min) || (max !== undefined && temperature > max))
    throw invalid(`Choose a temperature from ${min ?? 'its lowest'} to ${max ?? 'its highest'}.`);

  return temperature;
};

// Each climate service takes one value, and a mode must be one the thermostat offers.
const climateData = (service: Service, data: Data, attributes: Record<string, unknown>) => {
  switch (service) {
    case 'set_temperature':
      return { temperature: targetTemperature(data.temperature, attributes) };
    case 'set_hvac_mode':
      if (!listed(attributes, 'hvac_modes', data.mode)) throw invalid('Choose one of its modes.');

      return { hvac_mode: data.mode };
    case 'set_fan_mode':
      if (!listed(attributes, 'fan_modes', data.mode))
        throw invalid('Choose one of its fan modes.');

      return { fan_mode: data.mode };
    default:
      if (!listed(attributes, 'preset_modes', data.mode))
        throw invalid('Choose one of its presets.');

      return { preset_mode: data.mode };
  }
};

// A cover moves only where it says it can, and a fan changes only what it says it has.
// A cover moves to a whole percent; the contract's `position` also carries a speaker's seconds.
const coverPosition = (position: number | undefined, what: string) => {
  if (position === undefined) throw invalid(`Send the ${what} to move to.`);

  if (!Number.isInteger(position) || position > 100)
    throw invalid(`Choose a ${what} from 0 to 100.`);

  return position;
};

const coverData = (service: Service, data: Data) => {
  switch (service) {
    case 'set_cover_position':
      return { position: coverPosition(data.position, 'position') };
    case 'set_cover_tilt_position':
      return { tilt_position: coverPosition(data.position, 'tilt') };
    default:
      return {};
  }
};

const fanData = (service: Service, data: Data, attributes: Record<string, unknown>) => {
  switch (service) {
    case 'set_percentage':
      if (data.percentage === undefined) throw invalid('Send the speed to set.');

      return { percentage: data.percentage };
    case 'oscillate':
      if (data.oscillating === undefined) throw invalid('Say whether it oscillates.');

      return { oscillating: data.oscillating };
    case 'set_direction':
      if (data.mode !== 'forward' && data.mode !== 'reverse')
        throw invalid('Choose forward or reverse.');

      return { direction: data.mode };
    case 'set_preset_mode':
      if (!listed(attributes, 'preset_modes', data.mode))
        throw invalid('Choose one of its presets.');

      return { preset_mode: data.mode };
    default:
      return {};
  }
};

// An alarm takes a code only when it has a keypad's.
const alarmData = (data: Data, attributes: Record<string, unknown>) => {
  if (data.code !== undefined && attributes.code_format !== 'number')
    throw invalid("It doesn't take a code from the keypad.");

  return data.code === undefined ? {} : { code: data.code };
};

/**
 * Refuses a request its entity's domain doesn't take, one carrying data its service doesn't use,
 * and one the entity doesn't say it can do.
 */
export const checkCall = (
  { entity, service, data = {} }: FrameHomeCall,
  attributes: Record<string, unknown>,
) => {
  const call = callOf(entity, service);

  if (!call) throw invalid(`A ${domainOf(entity)} can't ${service}.`);

  const extra = Object.keys(data).filter(
    (field) => !(call.takes ?? []).some((taken) => taken === field),
  );

  if (extra.length) throw invalid(`${service} doesn't take ${extra.join(', ')}.`);

  if (!allows(entity, service, attributes)) throw invalid(`It doesn't say it can ${service}.`);
};

const serviceData = (call: FrameHomeCall, data: Data, attributes: Record<string, unknown>) => {
  switch (domainOf(call.entity)) {
    case 'climate':
      return climateData(call.service, data, attributes);
    case 'media_player':
      return mediaData(call, attributes);
    case 'cover':
      return coverData(call.service, data);
    case 'fan':
      return fanData(call.service, data, attributes);
    case 'alarm_control_panel':
      return alarmData(data, attributes);
    default:
      return {
        ...(data.brightness === undefined ? {} : { brightness_pct: data.brightness }),
        ...(data.colorTemp === undefined ? {} : { color_temp_kelvin: data.colorTemp }),
      };
  }
};

/** The Home Assistant call a frame's request becomes, once `checkCall` has let it through. */
export const homeServiceCall = (
  call: FrameHomeCall,
  attributes: Record<string, unknown>,
): HomeServiceCall => ({
  domain: domainOf(call.entity),
  service: call.service,
  data: serviceData(call, call.data ?? {}, attributes),
});

type Prompt = { title: string; body: string; label: string };

const prompt = (service: Service, name: string, deviceClass: unknown): Prompt => {
  switch (service) {
    case 'unlock':
      return {
        title: `Unlock ${name}?`,
        body: 'Anyone can open it until it locks again.',
        label: 'Unlock',
      };
    case 'open_cover':
      return {
        title: `Open ${name}?`,
        body:
          deviceClass === 'garage'
            ? 'The garage stays open until someone closes it.'
            : 'It stays open until someone closes it.',
        label: 'Open',
      };
    case 'alarm_disarm':
      return {
        title: `Disarm ${name}?`,
        body: 'Its sensors stop watching until someone arms it again.',
        label: 'Disarm',
      };
    case 'close_cover':
      return { title: `Close ${name}?`, body: 'Check that nothing is in the way.', label: 'Close' };
    default:
      return {
        title: `Change ${name}?`,
        body: 'This controls who can get into the home.',
        label: 'Continue',
      };
  }
};

type Pending = { binding: string; expires: number };

const KEPT = 32;

// Sorted, so the same request binds the same way however its fields were ordered.
const bindingOf = ({ entity, service, data = {} }: FrameHomeCall) =>
  JSON.stringify([entity, service, Object.entries(data).sort(([a], [b]) => a.localeCompare(b))]);

/**
 * Single-use confirmations for sensitive calls, each bound to one entity, service and data and good
 * for `ttlMs`. The server checks them; the frame only asks.
 */
export const createConfirmations = (ttlMs = 30_000, now: () => number = Date.now) => {
  const pending = new Map<string, Pending>();

  const prune = () => {
    for (const [token, { expires }] of pending) if (expires <= now()) pending.delete(token);

    // A frame tapping over and over keeps only its latest few.
    while (pending.size >= KEPT) pending.delete(pending.keys().next().value ?? '');
  };

  return {
    ask: (call: FrameHomeCall, entity: LiveEntity): FrameCallResult => {
      prune();

      const confirm = randomBytes(24).toString('base64url');

      pending.set(confirm, { binding: bindingOf(call), expires: now() + ttlMs });

      const name = entityName(call.entity, entity.attributes);

      return {
        status: 'confirm',
        confirm,
        ...prompt(call.service, name, entity.attributes.device_class),
      };
    },
    /** Spends the call's token; throws unless it was issued for exactly this call and is still good. */
    spend: (call: FrameHomeCall) => {
      const token = call.confirm ?? '';
      const found = pending.get(token);

      pending.delete(token);

      if (!found || found.expires <= now() || found.binding !== bindingOf(call))
        throw new RequestError('stale', 'That confirmation is no longer good. Ask again.');
    },
  };
};
