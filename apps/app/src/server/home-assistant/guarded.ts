import { ObjectOrEmptySchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { EntityState, HomeAssistantClient } from './client';
import { isSensitive } from './frame/domains';
import { domainOf } from './registry';

export const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

const ALWAYS_GUARDED: ReadonlyMap<string, string> = new Map([
  ['lock', 'a lock'],
  ['alarm_control_panel', 'an alarm'],
  ['conversation', "whatever Home Assistant's own assistant makes of it"],
]);

const STOPS_A_MOVING_DOOR = 'cover.stop_cover';

const RUNS_STEPS = new Set(['script', 'automation']);

const LEADS_ELSEWHERE = new Set([...RUNS_STEPS, 'scene']);

const CAN_REACH = new Set([
  ...ALWAYS_GUARDED.keys(),
  ...LEADS_ELSEWHERE,
  'cover',
  'group',
  'homeassistant',
]);

const ANY_DOMAIN = ['homeassistant', 'group'];
const WHOLE_PLACES = new Set(['all', 'area_id', 'device_id', 'floor_id', 'label_id']);

// oxlint-disable-next-line visor/comments -- what Home Assistant takes as entity ids
// Home Assistant takes ids in any case and several in one string, "light.desk, lock.front".
const wordsIn = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return value.split(',').map((word) => word.trim().toLowerCase());
  }

  if (Array.isArray(value)) return value.flatMap(wordsIn);

  return Object.entries(z.parse(ObjectOrEmptySchema, value)).flatMap(([key, inner]) => [
    key,
    ...wordsIn(inner),
  ]);
};

type Home = {
  client: Pick<HomeAssistantClient, 'steps'>;
  states: ReadonlyMap<string, EntityState>;
  seen: Set<string>;
};

const reachedThrough = async (entity: EntityState, home: Home): Promise<string[]> => {
  const { entity_id: id, attributes } = entity;

  if (isSensitive(id, attributes)) return [id];

  if (!RUNS_STEPS.has(domainOf(id))) return reachedBy(wordsIn(attributes.entity_id), home);

  const steps = await home.client.steps(id, attributes).catch(() => undefined);

  return steps === undefined || (await reachedBy(wordsIn(steps), home)).length ? [id] : [];
};

const reachedBy = async (words: readonly string[], home: Home): Promise<string[]> => {
  const { states, seen } = home;

  const services = new Set(
    words.filter((word) => !states.has(word)).map((word) => word.split('.')[0]),
  );

  const found: string[] = [];
  const named = [...words];

  if (words.some((word) => WHOLE_PLACES.has(word))) {
    const any = ANY_DOMAIN.some((domain) => services.has(domain));

    for (const { entity_id: id, attributes } of states.values()) {
      if (isSensitive(id, attributes) && (any || services.has(domainOf(id)))) found.push(id);

      if (LEADS_ELSEWHERE.has(domainOf(id)) && services.has(domainOf(id))) named.push(id);
    }
  }

  for (const word of named) {
    const entity = states.get(word);

    if (!entity || seen.has(word)) continue;

    seen.add(word);
    found.push(...(await reachedThrough(entity, home)));
  }

  return found.length ? found : [...ALWAYS_GUARDED.keys()].filter((domain) => services.has(domain));
};

export type ServiceCall = { domain: string; service: string; data: Record<string, unknown> };

export type Guarded = { id: string; name: string };

export const guardedBy = async (
  client: Pick<HomeAssistantClient, 'states' | 'steps'>,
  { domain, service, data }: ServiceCall,
): Promise<Guarded[]> => {
  const words = [`${domain}.${service}`, ...wordsIn(data)];

  if (words[0] === STOPS_A_MOVING_DOOR) return [];

  if (!words.some((word) => ENTITY_ID.test(word) && CAN_REACH.has(domainOf(word)))) return [];

  const states = new Map((await client.states()).map((entity) => [entity.entity_id, entity]));
  const ids = await reachedBy(words, { client, states, seen: new Set() });

  return [...new Set(ids)].toSorted().map((id) => {
    const name = states.get(id)?.attributes.friendly_name;

    return { id, name: typeof name === 'string' ? name : (ALWAYS_GUARDED.get(id) ?? id) };
  });
};
