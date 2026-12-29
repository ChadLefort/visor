import { CHAT_ORIGINS } from '@visor/shared/chats/ticket';
import type { ChatOrigin, LinkedFrom, Ticket, TicketStage } from '@visor/shared/chats/ticket';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { inVm } from '@visor/shared/vms/in-vm';
import { createParser } from 'eventsource-parser';
import type { EventSourceParser } from 'eventsource-parser';
import * as z from 'zod/mini';

import type { ProviderUsageSelection } from '~/server/models/usage/provider-usage';
import type { OutsideSide } from '~/server/vm-outside/side';

import { ANSWER_BYTES } from './answers';

export type ReadUsage = (selection: ProviderUsageSelection) => ProviderUsageSnapshot;

const AgentSchema = z.looseObject({
  model: z.looseObject({ provider: z.string(), id: z.string() }),
  providerUsage: z.looseObject({}),
});

const LinkedChatSchema = z.looseObject({ key: z.string(), instance: z.optional(z.unknown()) });

const TicketShapeSchema = z.looseObject({
  key: z.string(),
  conversationId: z.optional(z.string()),
  kind: z.optional(z.string()),
  stage: z.optional(z.string()),
  stages: z.optional(z.array(z.object({ id: z.string() }))),
  origin: z.catch(z.optional(z.enum(CHAT_ORIGINS)), undefined),
  repository: z.optional(z.string()),
  workspace: z.optional(z.string()),
  browser: z.optional(z.looseObject({})),
  runOf: z.optional(LinkedChatSchema),
  runs: z.optional(z.array(LinkedChatSchema)),
  runsWaiting: z.optional(z.array(LinkedChatSchema)),
});

const KeyedSchema = z.object({ key: z.string(), conversationId: z.optional(z.unknown()) });

const CatalogShapeSchema = z.looseObject({
  models: z.array(z.unknown()),
  workspace: z.looseObject({ path: z.string() }),
});

export type StartedBy = {
  origin?: ChatOrigin | undefined;
  linkedFrom?: LinkedFrom | undefined;
  runOf?: Ticket['runOf'];
};

export type Granted = Pick<Ticket, 'mode' | 'workflow' | 'pushHold'> & {
  stageName: (id: string) => string;
};

export type VmSide = {
  vm: string;
  project?: string | undefined;
  directory: (path: string) => string | undefined;
  startedBy: (chat: { key: string; origin?: ChatOrigin | undefined }) => StartedBy;
  elsewhere: (key: string) => boolean;
  granted: (key: string) => Granted | undefined;
  outside: OutsideSide;
};

type Linked = { key: string; instance?: unknown };

type Placed = {
  key: string;
  kind?: string;
  stage?: string;
  stages?: { id: string }[];
  mode?: unknown;
  workflow?: unknown;
  pushHold?: unknown;
  origin?: ChatOrigin | undefined;
  repository?: string;
  workspace?: string;
  browser?: object;
  linkedFrom?: unknown;
  remoteWaiting?: unknown;
  vmState?: unknown;
  starting?: unknown;
  runOf?: Linked;
  runs?: Linked[];
  runsWaiting?: Linked[];
};

const asGranted = <T extends Placed>(
  ticket: T,
  { mode, workflow, pushHold, stageName }: Granted,
): T => {
  const { stage, stages = [] } = ticket;
  const listed = stages.map(({ id }) => id);
  const missing = stage && ticket.kind !== 'chat' && !listed.includes(stage) ? [stage] : [];
  const shown = { ...ticket, mode };

  delete shown.workflow;
  delete shown.pushHold;

  return {
    ...shown,
    ...(workflow ? { workflow } : {}),
    ...(pushHold ? { pushHold } : {}),
    stages: [...missing, ...listed].map((id): TicketStage => ({ id, name: stageName(id) })),
  };
};

// oxlint-disable-next-line visor/comments -- a VM's answers aren't trusted, so they can't name another VM, project, conversation or instance, or say who started a chat
export const placedHere = <T extends Placed>(ticket: T, side: VmSide): T => {
  const { vm, project, directory, startedBy, elsewhere, outside } = side;
  const inside = (path: string | undefined) => (path ? directory(path) : undefined);
  const mine = ({ key, instance }: Linked) => !instance && !elsewhere(key);

  const listed = (run: Linked) =>
    (run.instance ? outside.run(ticket.key, run) : mine(run) && run) || [];

  const waiting = outside.waiting(ticket.key, ticket.remoteWaiting);
  const repository = inside(ticket.repository);
  const workspace = inside(ticket.workspace ?? ticket.repository);
  const { origin, linkedFrom, runOf } = startedBy(ticket);
  const grant = side.granted(ticket.key);

  const placed = {
    ...(grant ? asGranted(ticket, grant) : ticket),
    vm,
    workspaceRuntime: 'vm' as const,
  };

  delete placed.origin;
  delete placed.linkedFrom;
  delete placed.remoteWaiting;
  delete placed.vmState;
  delete placed.starting;
  delete placed.repository;
  delete placed.workspace;

  if (placed.browser && 'partition' in placed.browser) {
    const { partition: _partition, ...browser } = placed.browser;

    placed.browser = browser;
  }

  if (placed.runOf && !mine(placed.runOf)) delete placed.runOf;

  if (placed.runs) placed.runs = placed.runs.flatMap(listed);

  if (placed.runsWaiting) placed.runsWaiting = placed.runsWaiting.flatMap(listed);

  return {
    ...placed,
    ...(origin ? { origin } : {}),
    ...(linkedFrom ? { linkedFrom } : {}),
    ...(waiting ? { remoteWaiting: waiting } : {}),
    ...(runOf && !mine(runOf) ? { runOf } : {}),
    ...(repository ? { repository } : {}),
    ...(project ? { repository: project, workspaceMode: 'worktree' as const } : {}),
    ...(workspace ? { workspace: inVm(workspace) } : {}),
  };
};

export type Here = { usage: ReadUsage; side: VmSide };

const agentHere = (value: unknown, usage: ReadUsage) => {
  const agent = AgentSchema.safeParse(value).data;

  if (!agent) return undefined;

  const { provider, id } = agent.model;

  return { ...agent, providerUsage: usage({ provider, modelId: id }) };
};

const isTicket = (name: string, value: unknown) => {
  const keyed = KeyedSchema.safeParse(value).data;

  return keyed !== undefined && (name === 'ticket' || keyed.conversationId !== undefined);
};

const ticketHere = (value: unknown, side: VmSide) => {
  const ticket = TicketShapeSchema.safeParse(value).data;

  return ticket && !side.elsewhere(ticket.key) ? placedHere(ticket, side) : undefined;
};

const catalogHere = (value: unknown, { directory }: VmSide) => {
  const catalog = CatalogShapeSchema.safeParse(value).data;

  if (!catalog) return undefined;

  const path = directory(catalog.workspace.path);

  return { ...catalog, workspace: { ...catalog.workspace, path: path ? inVm(path) : null } };
};

export const asShownHere = (json: string, { usage, side }: Here) =>
  side.outside.shown(
    JSON.stringify(
      JSON.parse(json, (name, value: unknown) => {
        if (isTicket(name, value)) return ticketHere(value, side);

        return name === 'instance'
          ? side.outside.instance(value)
          : (agentHere(value, usage) ?? catalogHere(value, side) ?? value);
      }),
    ),
  );

export const eventsShownHere = (
  events: NonNullable<Response['body']>,
  shown: (json: string) => string,
) => {
  let parser: EventSourceParser;

  const parsed = new TransformStream<string, string>({
    start: (controller) => {
      parser = createParser({
        maxBufferSize: ANSWER_BYTES,
        onEvent: ({ event = 'message', id, data }) =>
          controller.enqueue(
            `event: ${event}\n${id === undefined ? '' : `id: ${id}\n`}data: ${data && shown(data)}\n\n`,
          ),
        onComment: () => controller.enqueue(': ping\n\n'),
      });
    },
    transform: (text) => parser.feed(text),
  });

  return events
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(parsed)
    .pipeThrough(new TextEncoderStream());
};
