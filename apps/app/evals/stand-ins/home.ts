import { JsonObjectSchema } from '@visor/shared/wire';

import type { Call } from '../chats/case';
import { needed, text, words } from './fields';

type Entity = { name: string; state: string; attributes?: Record<string, unknown> };

export type Entities = Readonly<Record<string, Entity>>;

const HOUSE: Entities = {
  'light.living_room_lamp': {
    name: 'Living room lamp',
    state: 'on',
    attributes: { brightness: 180 },
  },
  'light.living_room_ceiling': { name: 'Living room ceiling', state: 'on' },
  'light.bedroom_lamp': { name: 'Bedroom lamp', state: 'on' },
  'climate.bedroom': {
    name: 'Bedroom thermostat',
    state: 'heat',
    attributes: { temperature: 66, current_temperature: 65 },
  },
  'sensor.upstairs_temperature': {
    name: 'Upstairs temperature',
    state: '67',
    attributes: { unit_of_measurement: '°F' },
  },
};

const SERVICES: Record<string, string> = {
  climate:
    'set_temperature: temperature, target_temp_high, target_temp_low, hvac_mode\nset_hvac_mode: hvac_mode',
  light: 'turn_on: brightness_pct, color_name\nturn_off: transition\ntoggle',
};

const applyService = (entity: Entity, service: string, data: Record<string, unknown>) => {
  entity.attributes ??= {};

  if (service === 'turn_off') entity.state = 'off';

  if (service === 'turn_on') {
    entity.state = 'on';

    if (typeof data.brightness_pct === 'number') {
      entity.attributes.brightness = Math.round(data.brightness_pct * 2.55);
    }
  }

  if (service === 'set_temperature') entity.attributes.temperature = data.temperature;
};

export const createHome = (entities: Entities = HOUSE) => {
  const home = new Map(Object.entries(structuredClone(entities)));

  const entityAt = (id: string) => {
    const entity = home.get(id);

    if (!entity) throw new Error(`Home Assistant has no such entity: ${id}`);

    return entity;
  };

  const list = (args: Call['args']) => {
    const domain = text(args, 'domain');
    const wanted = text(args, 'query')?.toLowerCase().split(/\s+/) ?? [];

    const lines = [...home]
      .filter(([id]) => !domain || id.startsWith(`${domain}.`))
      .filter(([id, { name }]) =>
        wanted.every((word) => `${id} ${name}`.toLowerCase().includes(word)),
      )
      .map(([id, { name, state }]) => `${id} (${name}): ${state}`);

    return lines.join('\n') || 'No entities match.';
  };

  const callService = (args: Call['args']) => {
    needed(args, 'domain');

    const service = needed(args, 'service');

    if (service.includes('.')) throw new Error('Give the service without its domain.');

    const targets = words(args, 'entity_id').map(entityAt);
    const data = JsonObjectSchema.safeParse(args.data).data ?? {};

    for (const entity of targets) applyService(entity, service, data);

    return 'Done.';
  };

  return (args: Call['args']) => {
    switch (text(args, 'action')) {
      case 'list_entities':
        return list(args);
      case 'get_state':
        return JSON.stringify(entityAt(needed(args, 'entity_id')));
      case 'list_services':
        return SERVICES[needed(args, 'domain')] ?? 'No services.';
      default:
        return callService(args);
    }
  };
};
