import { StringEnum } from '@earendil-works/pi-ai';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { PromptInput } from '@earendil-works/pi-durable';
import { arr, map, obj, opt, str, union, unknown } from '@earendil-works/pi-schema';
import type { Static } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { howToReach, LOADED, offersCodemode } from '~/server/runtime/codemode-guidance';
import { sandboxedConversation } from '~/server/sandbox/tools';
import { refuseExtraFields, requireField } from '~/server/tools/action-fields';
import { textOutput } from '~/server/tools/text-output';
import { ItemDoc, readOwnedItem } from '~/server/workflow/documents';
import { isOwnersTurn } from '~/server/workflow/owners-word';

import { ServiceRefusedError } from './client';
import type { EntityState, HomeAssistantClient } from './client';
import { changedLine, entityLine, homeUnits, localTimes } from './entity-text';
import type { HomeUnits } from './entity-text';
import { ENTITY_ID, guardedBy } from './guarded';
import type { ServiceCall } from './guarded';

const LISTED = 150;
const ATTRIBUTES_LIMIT = 4000;
const WHAT = 'Home Assistant tools';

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

  const name =
    typeof entity.attributes.friendly_name === 'string' ? entity.attributes.friendly_name : '';

  const text = `${entity.entity_id} ${name}`.toLowerCase();

  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
};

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
        `${domain}.${name}${service.response?.optional === false ? ' (returns data)' : ''}${service.description ? `: ${service.description}` : ''}${
          Object.keys(service.fields ?? {}).length
            ? `\n  fields: ${Object.keys(service.fields ?? {}).join(', ')}`
            : ''
        }`,
    )
    .join('\n');

const PARAMETERS = obj({
  action: StringEnum(['list', 'get_state', 'list_services', 'call_service'] as const),
  domain: opt(str({ minLength: 1, maxLength: 60 })),
  query: opt(str({ minLength: 1, maxLength: 100 })),
  entity_id: opt(union([str({ minLength: 1 }), arr(str({ minLength: 1 }))])),
  service: opt(str({ minLength: 1, maxLength: 60 })),
  data: opt(map(unknown())),
});

type Args = Static<typeof PARAMETERS>;

type Action = Args['action'];

const FIELDS: Record<Action, ReadonlySet<string>> = {
  list: new Set(['domain', 'query']),
  get_state: new Set(['entity_id']),
  list_services: new Set(['domain']),
  call_service: new Set(['domain', 'service', 'entity_id', 'data']),
};

const units = async (client: HomeAssistantClient) => homeUnits(await client.info());

const getState = async (client: HomeAssistantClient, args: Args) => {
  const id = requireField(args.entity_id, args.action, 'entity_id');

  if (typeof id !== 'string' || !ENTITY_ID.test(id)) {
    throw new Error('get_state reads one `entity_id`, like light.kitchen.');
  }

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

// oxlint-disable-next-line visor/comments -- Home Assistant refuses these services, and runs nothing, unless their answer is asked for
const answersOnly = async (client: HomeAssistantClient, domain: string, service: string) =>
  (await client.services()).find((entry) => entry.domain === domain)?.services[service]?.response
    ?.optional === false;

// oxlint-disable-next-line visor/comments -- Home Assistant answers with what changed during the call, leaving out unknown ids and devices that are slow or were that way already
const unchangedLines = async (client: HomeAssistantClient, ids: string[], home: HomeUnits) => {
  const asked = ids.filter((id) => ENTITY_ID.test(id));

  const states = asked.length ? await client.states().catch(() => undefined) : undefined;

  return states
    ? asked.map((id) => {
        const entity = states.find(({ entity_id }) => entity_id === id);

        return entity ? changedLine(entity, home) : `${id}: no such entity, find it with \`list\``;
      })
    : [];
};

const answerText = (answered: unknown, home: HomeUnits) => {
  const written = localTimes(JSON.stringify(answered), home);

  return written.length > ATTRIBUTES_LIMIT
    ? `${written.slice(0, ATTRIBUTES_LIMIT)}\nThe answer is cut here. Ask for less to see the rest.`
    : written;
};

type OwnersTurn = () => Promise<boolean>;

const holdForOwner = async (client: HomeAssistantClient, call: ServiceCall) => {
  const guarded = await guardedBy(client, call);

  if (!guarded.length) return;

  throw new Error(
    `Held, nothing has changed. This reaches ${guarded.join(' and ')}, and the owner didn't send the latest message here. End your turn with one short question that names it, like "Unlock the front door?", and make this same call again once they say yes. A subagent says so in its report instead.`,
  );
};

const callService = async (client: HomeAssistantClient, args: Args, ownersTurn: OwnersTurn) => {
  // Home Assistant finds a service whatever its case, so the block list is asked the same way.
  const domain = requireField(args.domain, args.action, 'domain').trim().toLowerCase();
  const service = requireField(args.service, args.action, 'service').trim().toLowerCase();

  if (BLOCKED_DOMAINS.has(domain)) {
    throw new Error(`Visor doesn't call ${domain} services; they run code outside the home.`);
  }

  // Read first, so a failed read can't hide a call that already ran.
  const home = await units(client);

  const data = { ...args.data, ...(args.entity_id ? { entity_id: args.entity_id } : {}) };

  if (!(await ownersTurn())) await holdForOwner(client, { domain, service, data });

  let changed: EntityState[];

  try {
    changed = await client.callService(domain, service, data);
  } catch (error) {
    if (!(error instanceof ServiceRefusedError)) throw error;

    if (!(await answersOnly(client, domain, service).catch(() => false))) throw error;

    return answerText(await client.askService(domain, service, data), home);
  }

  const unchanged = await unchangedLines(
    client,
    [args.entity_id ?? []]
      .flat()
      .filter((id) => !changed.some(({ entity_id }) => entity_id === id)),
    home,
  );

  return [
    changed.length
      ? `Done. Now:\n${changed.map((entity) => changedLine(entity, home)).join('\n')}`
      : 'Sent.',
    ...(unchanged.length ? [`No change reported yet:\n${unchanged.join('\n')}`] : []),
  ].join('\n');
};

const ACTIONS: Record<
  Action,
  (client: HomeAssistantClient, args: Args, ownersTurn: OwnersTurn) => Promise<string>
> = {
  list: async (client, args) => {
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
      '`list` shows entities and their states. Filter by `domain` (light, switch, climate, sensor, cover, lock, media_player...) and by words in the id or name as `query`, such as a room; without a filter, a big home only counts its domains.',
      "`get_state` reads one `entity_id`'s state and attributes, such as a thermostat's target, a light's brightness or a sensor's reading.",
      "`list_services` lists the services a `domain` offers and the fields they take, before calling one you haven't used.",
      '`call_service` runs a `domain`\'s `service`, such as light.turn_on, climate.set_temperature or lock.lock, with optional `data` and an `entity_id` or a list of them. It answers with the new states, so read again only when it gives none. weather.get_forecasts with data {"type": "daily"} reads a forecast.',
      'Reach a lock, a door, a gate or an alarm, also through a scene, a script or a switch that opens one, only when the owner asked for it.',
      'Entity ids, domains and service names are only for calls; never say them to the owner. Name things by their friendly names and say how they are now, like "The bedroom lamp is on", not how they changed, like "from off to on".',
      "Readings already come in the home's own time zone and units, so repeat them as they are.",
    ].join(' '),
    parameters: PARAMETERS,
    execute: async (args, api, context) => {
      await requirePersonal(api, api.conversationId, WHAT, context);

      if (await sandboxedConversation(api, context)) {
        throw new Error("A sandboxed chat can't reach the owner's home.");
      }

      refuseExtraFields(args.action, args, FIELDS);

      const ownersTurn = () => api.commit((tx) => isOwnersTurn(tx, api.conversationId), context);

      return textOutput(await ACTIONS[args.action](client, args, ownersTurn));
    },
  });

const ASSIST = [
  "You're talking through the owner's Home Assistant assistant, by voice or typed in Assist, and your replies may be read aloud.",
  'Answer in one or two short, plain sentences: no Markdown, lists, links, code or emoji.',
  'Act on clear requests right away without asking to confirm, and say briefly what you did.',
].join(' ');

const FIRST_CALL =
  "Start with one script: text(await api('home_assistant')); return tools.home_assistant({ action: 'list', query: 'lamp' }); Then change things with the ids it gave: tools.home_assistant({ action: 'call_service', domain: 'light', service: 'turn_off', entity_id: ['light.desk_lamp', 'light.shelf'] }).";

const home = (input: PromptInput, voice: boolean) =>
  [
    `The owner's home runs on Home Assistant. Look at it and control it with home_assistant, ${voice ? LOADED : howToReach(input)}.`,
    'Every call is a round trip the owner waits on, so use as few as you can. Its list action already shows states, and call_service returns the new ones.',
    ...(!voice && offersCodemode(input) ? [FIRST_CALL] : []),
    'Standard services like light.turn_on, switch.turn_off, cover.open_cover and climate.set_temperature need no list_services lookup.',
  ].join(' ');

export const createHomeAssistantExtension = (options: { client: HomeAssistantClient }) =>
  defineExtension({
    name: 'durable.home-assistant',
    sections: [
      personalSection('home', async (input, context) => {
        if (!(await options.client.configured())) return undefined;

        const { item: owned } = await readOwnedItem(input.read, input.conversationId, context);

        if (owned?.sandboxed) return undefined;

        const item = (await input.read.snapshot(ItemDoc, input.conversationId, context))?.item;

        const voice = item?.origin === 'voice';

        return [home(input, voice), ...(voice ? [ASSIST] : [])].join('\n\n');
      }),
    ],
    tools: [homeAssistantTool(options.client)],
  });
