import { StringEnum } from '@earendil-works/pi-ai';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { arr, map, obj, opt, type Static, str, union, unknown } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tool-catalog';

import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { textOutput } from '~/server/tools/text-output';
import { ItemDoc } from '~/server/workflow/documents';

import type { EntityState, HomeAssistantClient } from './client';
import { changedLine, entityLine, type HomeUnits, homeUnits, localTimes } from './entity-text';

const LISTED = 150;
const ATTRIBUTES_LIMIT = 4000;
const WHAT = 'Home Assistant tools';
const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

// The same services Hermes refused: each one runs code or reaches past the home itself.
const BLOCKED_DOMAINS = new Set([
  'shell_command',
  'command_line',
  'python_script',
  'pyscript',
  'hassio',
  'rest_command',
]);

const matches = (entity: EntityState, domain?: string, query?: string) => {
  if (domain && !entity.entity_id.startsWith(`${domain}.`)) return false;

  if (!query) return true;

  const name = String(entity.attributes.friendly_name ?? '');

  return `${entity.entity_id} ${name}`.toLowerCase().includes(query.toLowerCase());
};

// Without a filter the whole home is too long to read, so it's counted by domain instead.
const listing = (states: EntityState[], units: HomeUnits, domain?: string, query?: string) => {
  const found = states.filter((entity) => matches(entity, domain, query));

  if (!domain && !query && found.length > LISTED) {
    const counts = new Map<string, number>();

    for (const entity of found) {
      const name = entity.entity_id.split('.')[0] ?? '';

      counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    const lines = [...counts].map(([name, count]) => `${name}: ${count}`);

    return `${found.length} entities. Filter by domain or name to list them.\n${lines.join('\n')}`;
  }

  if (!found.length) return 'No entity matches that.';

  const lines = found.slice(0, LISTED).map((entity) => entityLine(entity, units));
  const more = found.length - lines.length;

  return [...lines, ...(more > 0 ? [`…and ${more} more. Narrow the filter.`] : [])].join('\n');
};

type Services = Awaited<ReturnType<HomeAssistantClient['services']>>[number]['services'];

const serviceLines = (domain: string, services: Services) =>
  Object.entries(services)
    .map(
      ([name, service]) =>
        `${domain}.${name}${service.description ? `: ${service.description}` : ''}${
          Object.keys(service.fields ?? {}).length
            ? `\n  fields: ${Object.keys(service.fields ?? {}).join(', ')}`
            : ''
        }`,
    )
    .join('\n');

const PARAMETERS = obj({
  action: StringEnum(['list_entities', 'get_state', 'list_services', 'call_service'] as const),
  domain: opt(str({ minLength: 1, maxLength: 60 })),
  query: opt(str({ minLength: 1, maxLength: 100 })),
  entity_id: opt(union([str({ minLength: 1 }), arr(str({ minLength: 1 }))])),
  service: opt(str({ minLength: 1, maxLength: 60 })),
  data: opt(map(unknown())),
});

type Args = Static<typeof PARAMETERS>;

type Action = Args['action'];

// What each action takes, so a field meant for another one is refused rather than ignored.
const FIELDS: Record<Action, ReadonlySet<string>> = {
  list_entities: new Set(['domain', 'query']),
  get_state: new Set(['entity_id']),
  list_services: new Set(['domain']),
  call_service: new Set(['domain', 'service', 'entity_id', 'data']),
};

const requireField = <T>(value: T | undefined, action: Action, field: string) => {
  if (value === undefined) throw new Error(`${action} needs \`${field}\`.`);

  return value;
};

const units = async (client: HomeAssistantClient) => homeUnits(await client.info());

const getState = async (client: HomeAssistantClient, args: Args) => {
  const id = requireField(args.entity_id, args.action, 'entity_id');

  if (typeof id !== 'string' || !ENTITY_ID.test(id))
    throw new Error('get_state reads one `entity_id`, like light.kitchen.');

  const [entity, home] = await Promise.all([client.state(id), units(client)]);
  const changed = entity.last_changed ? localTimes(entity.last_changed, home) : 'unknown';
  const attributes = localTimes(JSON.stringify(entity.attributes, null, 2), home);
  const temperature = home.temperature ? `Temperatures are in ${home.temperature}.\n` : '';

  return `${entityLine(entity, home)}\nLast changed ${changed}\n${temperature}${attributes.slice(0, ATTRIBUTES_LIMIT)}`;
};

const listServices = async (client: HomeAssistantClient, args: Args) => {
  const domain = requireField(args.domain, args.action, 'domain');
  const found = (await client.services()).find((entry) => entry.domain === domain);

  return found ? serviceLines(domain, found.services) : `Home Assistant has no ${domain} services.`;
};

const callService = async (client: HomeAssistantClient, args: Args) => {
  // Home Assistant finds a service whatever its case, so the block list is asked the same way.
  const domain = requireField(args.domain, args.action, 'domain').trim().toLowerCase();
  const service = requireField(args.service, args.action, 'service').trim().toLowerCase();

  if (BLOCKED_DOMAINS.has(domain))
    throw new Error(`Visor doesn't call ${domain} services; they run code outside the home.`);

  // Read first, so a failed read can't hide a call that already ran.
  const home = await units(client);

  const changed = await client.callService(domain, service, {
    ...args.data,
    ...(args.entity_id ? { entity_id: args.entity_id } : {}),
  });

  return changed.length
    ? `Done. Now:\n${changed.map((entity) => changedLine(entity, home)).join('\n')}`
    : 'Done.';
};

const ACTIONS: Record<Action, (client: HomeAssistantClient, args: Args) => Promise<string>> = {
  list_entities: async (client, args) => {
    const [states, home] = await Promise.all([client.states(), units(client)]);

    return listing(states, home, args.domain, args.query);
  },
  get_state: getState,
  list_services: listServices,
  call_service: callService,
};

// Calling a service can't safely run twice, so no action reruns after a restart.
const homeAssistantTool = (client: HomeAssistantClient) =>
  defineTool({
    ...toolRegistration('home_assistant'),
    description: [
      "Look at and control the owner's home through Home Assistant.",
      '`list_entities` lists entities and their states, filtered by `domain` (light, switch, climate, sensor, cover, lock, media_player...) and by words in the entity id or name as `query`, such as a room.',
      "`get_state` reads one `entity_id`'s state and attributes, such as a thermostat's target, a light's brightness or a sensor's reading.",
      "`list_services` lists the services a `domain` offers and the fields they take, before calling one you haven't used.",
      "`call_service` runs a `domain`'s `service`, such as light.turn_on, climate.set_temperature or lock.lock, with an optional `entity_id` and `data`. Check the entity's state first.",
      'Entity ids, domains and service names are only for calls; never say them to the owner. Name things by their friendly names and say how they are now, like "The bedroom lamp is on", not how they changed, like "from off to on".',
      "Readings already come in the home's own time zone and units, so repeat them as they are.",
    ].join(' '),
    parameters: PARAMETERS,
    execute: async (args, api, context) => {
      await requirePersonal(api, api.conversationId, WHAT, context);

      const extra = Object.keys(args).filter(
        (field) => field !== 'action' && !FIELDS[args.action].has(field),
      );

      if (extra.length)
        throw new Error(
          `${args.action} doesn't take ${extra.map((field) => `\`${field}\``).join(', ')}.`,
        );

      return textOutput(await ACTIONS[args.action](client, args));
    },
  });

// Home Assistant waits on every reply, often out loud, so these chats keep it short and quick.
const ASSIST = [
  "You're talking through the owner's Home Assistant assistant, by voice or typed in Assist, and your replies may be read aloud.",
  'Answer in one or two short, plain sentences: no Markdown, lists, links, code or emoji.',
  'Act on clear requests right away without asking to confirm, except for locks, garage doors and alarms, and say briefly what you did.',
].join(' ');

// A voice chat starts with home_assistant loaded; other chats load it with tool_search.
const home = (voice: boolean) =>
  [
    `The owner's home runs on Home Assistant. Look at it and control it with home_assistant${voice ? '' : ', loaded with tool_search'}.`,
    'Every call is a round trip the owner waits on, so use as few as you can. Its list_entities action already shows states, and call_service returns the new ones.',
    'Standard services like light.turn_on, switch.turn_off, cover.open_cover and climate.set_temperature need no list_services lookup.',
  ].join(' ');

export const createHomeAssistantExtension = (options: { client: HomeAssistantClient }) =>
  defineExtension({
    name: 'durable.home-assistant',
    sections: [
      personalSection('home', async (input, context) => {
        if (!(await options.client.configured())) return undefined;

        const item = (await input.read.snapshot(ItemDoc, input.conversationId, context))?.item;

        const voice = item?.origin === 'voice';

        return [home(voice), ...(voice ? [ASSIST] : [])].join('\n\n');
      }),
    ],
    tools: [homeAssistantTool(options.client)],
  });
