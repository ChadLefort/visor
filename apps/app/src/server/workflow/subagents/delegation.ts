import type { Context } from '@earendil-works/chord/context';
import { AgentDoc, section } from '@earendil-works/pi-durable';
import type {
  AgentChange,
  AgentState,
  ConversationId,
  ConversationOwnership,
  DocumentReader,
  PromptInput,
  TaskId,
  ToolExecutionApi,
  Tx,
} from '@earendil-works/pi-durable';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { hasStages, modelReference } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';
import { stageRefusal } from '@visor/shared/workflow/workflow-policy';

import { configureModel } from '~/server/models/agent-model';
import { durableId } from '~/server/runtime/durable-ids';
import { startBackgroundTask } from '~/server/runtime/harness';
import { textOutput } from '~/server/tools/text-output';
import { definitionScope } from '~/server/workflow/definition-catalog';
import { itemWorkflow } from '~/server/workflow/item-workflow';

import { ParentDoc, readOwnedItem } from '../documents';
import type { StoredItem } from '../documents';
import { PRIMARY_ONLY } from '../primary-only';
import { loadAgentCatalog, resolveAgentModel, resolveRequestedModel } from './agent-catalog';
import type { AgentDefinition } from './agent-catalog';
import { AgentsDoc, agentTaskId } from './documents';
import type { StoredAgent } from './documents';
import { answerText } from './ending';
import { followUpSubagent, nameOf, runChild, SubagentReporter } from './follow-up';

export const ROLES = ['investigator', 'reviewer', 'implementer'] as const;

type ReadSettings = () => Promise<Pick<SettingsValues, 'agentsRoot' | 'workflow' | 'workflows'>>;

export type AgentSources = { settings: ReadSettings; profileAgents: string };

const catalogFor = async (
  read: DocumentReader,
  id: ConversationId,
  context: Context,
  { settings, profileAgents }: AgentSources,
) => {
  const { owner, item } = await readOwnedItem(read, id, context);
  const cwd = (await read.snapshot(AgentDoc, id, context))?.cwd;

  return {
    owner,
    item,
    catalog: await loadAgentCatalog(definitionScope(item, cwd), {
      agentsRoot: (await settings()).agentsRoot,
      profileAgents,
    }),
  };
};

export const toolsFor = (
  api: Pick<ToolExecutionApi, 'registry'>,
  inherited: AgentState['tools'],
  definition?: AgentDefinition,
  withheld: readonly string[] = [],
): AgentChange['tools'] => {
  const registered = api.registry.tools().map(({ tool }) => tool);
  const own = definition?.tools && new Set(definition.tools);

  const allowed = Array.isArray(inherited)
    ? new Set(inherited.filter((name) => !own || own.has(name)))
    : own;

  const removed = new Set([
    ...(inherited && !Array.isArray(inherited) ? inherited.remove : []),
    ...(definition?.disallowedTools ?? []),
    ...Object.keys(PRIMARY_ONLY),
    ...withheld,
  ]);

  if (!allowed) return { remove: registered.filter((tool) => removed.has(tool.name)) };

  return registered.filter((tool) => allowed.has(tool.name) && !removed.has(tool.name));
};

export type ChildSpec = {
  args: { role: (typeof ROLES)[number]; assignment: string };
  owner: ConversationId;
  item?: StoredItem | null;
  definition?: AgentDefinition;
  resolved?: Awaited<ReturnType<typeof resolveAgentModel>>;
  cwd?: string;
  tools?: AgentChange['tools'];
} & ({ readOnly: boolean } | { place: string });

const SUBAGENT =
  'You are a subagent: the conversation that delegated to you reads your final answer. Only the primary conversation reports or changes the stage, prepares the workspace and its services, asks the owner and starts chats, so put anything for those in your answer.';

// Where the primary prepared the work, since a subagent can't prepare it.
const workplace = (item: StoredItem | null | undefined) => {
  if (!item?.workspace) return undefined;

  const branch = item.branch ? ` on branch ${item.branch}` : '';

  const services = item.services?.length
    ? ` Its dev servers: ${item.services.map(({ service, origin }) => `${service} at ${origin}`).join(', ')}.`
    : '';

  return `You work in your primary's workspace, ${item.workspace}${branch}.${services}`;
};

const permission = (readOnly: boolean) =>
  readOnly
    ? 'You are read-only: inspect and report, never edit files or run mutating commands.'
    : 'You may edit the shared worktree. Coordinate with the primary agent and keep to your assignment.';

export const createChild = async (tx: Tx, spec: ChildSpec, ownership: ConversationOwnership) => {
  const { owner, definition, resolved } = spec;
  const created = await tx.createConversation({ ownership });

  await configureModel(tx, created.id, {
    ...(spec.cwd ? { cwd: spec.cwd } : {}),
    ...(spec.tools ? { tools: spec.tools } : {}),
    ...(resolved ? { model: resolved.model, thinkingLevel: resolved.thinkingLevel } : {}),
    instructions: [
      definition?.prompt,
      SUBAGENT,
      ...('place' in spec ? [spec.place] : [workplace(spec.item), permission(spec.readOnly)]),
    ]
      .filter(Boolean)
      .join('\n\n'),
  });
  (await tx.doc(ParentDoc, created.id)).owner = owner;

  return created.id;
};

export const agentRecord = (
  spec: ChildSpec,
  id: string,
  conversationId: ConversationId,
): StoredAgent => {
  const { args, definition, resolved } = spec;

  return {
    id,
    ...(spec.item && hasStages(spec.item) ? { stage: spec.item.stage } : {}),
    role: args.role,
    assignment: args.assignment.slice(0, 500),
    ...(definition ? { agentName: definition.name } : {}),
    ...(definition?.color ? { color: definition.color } : {}),
    ...(definition?.icon ? { icon: definition.icon } : {}),
    ...(resolved
      ? {
          model: modelReference(resolved.model.provider, resolved.model.modelId),
          thinking: resolved.thinkingLevel,
        }
      : {}),
    status: 'running',
    conversationId,
  };
};

const foregroundChild = (api: ToolExecutionApi, context: Context, spec: ChildSpec) =>
  api.commit(async (tx) => {
    const existing = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];

    if (existing) return existing.id;

    const child = await createChild(tx, spec, { kind: 'task', taskId: api.taskId });

    (await tx.doc(AgentsDoc, spec.owner)).agents[String(api.taskId)] = agentRecord(
      spec,
      String(api.taskId),
      child,
    );

    return child;
  }, context);

const startBackground = (api: ToolExecutionApi, context: Context, spec: ChildSpec) =>
  api.commit(async (tx) => {
    const agents = (await tx.doc(AgentsDoc, spec.owner)).agents;
    const call = String(api.taskId);
    const existing = Object.values(agents).find((agent) => agent.call === call);

    if (existing) return existing;

    const name = spec.definition?.name ?? `The ${spec.args.role}`;

    const reporter = await startBackgroundTask(tx, SubagentReporter, {
      owner: spec.owner,
      assignment: spec.args.assignment,
      name,
    });

    const child = await createChild(tx, spec, { kind: 'task', taskId: reporter });

    const record = {
      ...agentRecord(spec, String(reporter), child),
      background: true,
      call,
    };

    agents[record.id] = record;

    return record;
  }, context);

const DESCRIPTION_LIMIT = 300;

type ListedAgent = Awaited<ReturnType<typeof loadAgentCatalog>>['definitions'][number];

const agentLine = ({ name, description, model, source }: ListedAgent) => {
  const about = [source, model && modelReference(model.provider, model.modelId)];
  const cut = description.length > DESCRIPTION_LIMIT;

  return `- ${name} (${about.filter(Boolean).join(', ')}): ${cut ? `${description.slice(0, DESCRIPTION_LIMIT)}…` : description}`;
};

const agentsText = async (input: PromptInput, context: Context, sources: AgentSources) => {
  try {
    const { catalog } = await catalogFor(input.read, input.conversationId, context, sources);
    const enabled = catalog.definitions.filter((definition) => definition.enabled);

    if (!enabled.length) return undefined;

    return [
      "The agents you can name in hand_off's `agent`, global ones and the project's .visor/agents and .pi/agents together, a project's replacing a global one of the same name:",
      ...enabled.map(agentLine),
    ].join('\n');
  } catch (error) {
    return `The owner's agent definitions didn't load, so hand off only to a general helper, without \`agent\`: ${error instanceof Error ? error.message : 'Visor could not read them.'}`;
  }
};

export const createAgentsSection = (sources: AgentSources) =>
  section('agents', async (input, context) =>
    input.agent.tools.some((tool) => tool.name === TOOL_NAMES.hand_off)
      ? agentsText(input, context, sources)
      : undefined,
  );

export const childModel = async (
  api: Pick<ToolExecutionApi, 'models'>,
  definition: AgentDefinition | undefined,
  inherited: AgentState | null | undefined,
  requested?: string,
) => {
  const thinkingLevel = inherited?.thinkingLevel ?? 'medium';

  if (requested) {
    return resolveRequestedModel(api, requested, definition?.thinking ?? thinkingLevel);
  }

  const inheritedModel = inherited?.model
    ? {
        model: inherited.model,
        thinkingLevel,
      }
    : undefined;

  return definition
    ? await resolveAgentModel(api, definition, {
        model: inherited?.model,
        thinkingLevel,
      })
    : inheritedModel;
};

export const stageReadOnly = async (
  item: StoredItem | undefined,
  sources: Pick<AgentSources, 'settings'>,
) =>
  Boolean(
    item &&
    hasStages(item) &&
    stageRefusal(item, 'mutate', itemWorkflow(workflowLookup(await sources.settings()), item)),
  );

export type DelegateArgs = {
  role?: (typeof ROLES)[number];
  assignment: string;
  agent?: string;
  resume?: string;
  background?: boolean;
  model?: string;
};

const unknownAgent = (agents: readonly StoredAgent[]) => {
  const resumable = agents.filter((agent) => !agent.council);

  return new Error(
    resumable.length
      ? `No subagent with that id belongs to this conversation. Its subagents: ${resumable.map((agent) => `${nameOf(agent)} (id ${agent.id}, ${agent.role}, ${agent.status})`).join('; ')}.`
      : 'This conversation has no subagents to resume.',
  );
};

const nestedNote = (requested: boolean | undefined, answer: string) =>
  requested
    ? `This nested background request ran in the foreground so its answer reaches you.\n\n${answer}`
    : answer;

const backgroundNotice = (record: StoredAgent, verb: string) =>
  textOutput(
    `${nameOf(record)} (id ${record.id}) ${verb} in the background. Its report arrives as a message when it finishes; keep going or end your turn to wait for it.`,
  );

const finishSteer = async (
  outcome: Extract<Awaited<ReturnType<typeof followUpSubagent>>, { kind: 'steered' }>,
  requested: boolean | undefined,
  runInBackground: boolean,
  api: ToolExecutionApi,
  context: Context,
) => {
  const { record } = outcome;

  if (runInBackground) {
    return textOutput(
      `Steered ${nameOf(record)} (id ${record.id}) with your message; its report will arrive when it finishes.`,
    );
  }

  const settled = await outcome.submission.wait(context);

  const { text } = await api.commit(
    (tx) => answerText(tx, record.conversationId, settled),
    context,
  );

  return textOutput(nestedNote(requested, text));
};

const finishResume = async (
  record: StoredAgent,
  requested: boolean | undefined,
  runInBackground: boolean,
  api: ToolExecutionApi,
  context: Context,
) => {
  if (runInBackground) return backgroundNotice(record, 'resumed');

  const settled = await api.waitForTask<string>(
    durableId<TaskId<string>>(Number(agentTaskId(record))),
    context,
  );

  if (settled.state.outcome.status !== 'completed') {
    throw new Error('The resumed subagent did not finish.');
  }

  return textOutput(nestedNote(requested, settled.state.outcome.result));
};

const resumeSubagent = async (
  args: DelegateArgs & { resume: string },
  owner: ConversationId,
  api: ToolExecutionApi,
  context: Context,
) => {
  const runInBackground = (args.background ?? true) && owner === api.conversationId;
  const inherited = await api.snapshot(AgentDoc, api.conversationId, context);

  const resolved = args.model
    ? await resolveRequestedModel(api, args.model, inherited?.thinkingLevel ?? 'medium')
    : undefined;

  const outcome = await followUpSubagent(
    api,
    {
      owner,
      id: args.resume,
      content: args.assignment,
      call: String(api.taskId),
      steerRequestId: `steer:${api.taskId}`,
      background: runInBackground,
      ownerTaskId: api.taskId,
      resolved,
      onMissing: unknownAgent,
      onCouncil: () =>
        new Error("A council member can't be resumed; start a new subagent instead."),
      callerConversationId: api.conversationId,
    },
    context,
  );

  await api.details({ conversationId: outcome.record.conversationId }, context);

  return outcome.kind === 'steered'
    ? finishSteer(outcome, args.background, runInBackground, api, context)
    : finishResume(outcome.record, args.background, runInBackground, api, context);
};

const buildChildSpec = async (
  sources: AgentSources,
  args: DelegateArgs & { role: (typeof ROLES)[number] },
  api: ToolExecutionApi,
  context: Context,
): Promise<ChildSpec> => {
  const { owner, item, catalog } = await catalogFor(api, api.conversationId, context, sources);

  const definition = args.agent
    ? catalog.definitions.find((candidate) => candidate.name === args.agent && candidate.enabled)
    : undefined;

  if (args.agent && !definition) throw new Error(`No enabled agent is named ${args.agent}.`);

  const inherited = await api.snapshot(AgentDoc, api.conversationId, context);

  return {
    args: { role: args.role, assignment: args.assignment },
    readOnly: await stageReadOnly(item, sources),
    owner,
    item,
    definition,
    resolved: await childModel(api, definition, inherited, args.model),
    cwd: inherited?.cwd,
    tools: toolsFor(api, inherited?.tools, definition),
  };
};

export const delegateTo =
  (sources: AgentSources) =>
  async (args: DelegateArgs, api: ToolExecutionApi, context: Context) => {
    if (args.resume) {
      const { owner } = await readOwnedItem(api, api.conversationId, context);

      return resumeSubagent({ ...args, resume: args.resume }, owner, api, context);
    }

    if (!args.role) throw new Error('A subagent needs `role`.');

    const spec = await buildChildSpec(sources, { ...args, role: args.role }, api, context);

    if ((args.background ?? true) && spec.owner === api.conversationId) {
      const record = await startBackground(api, context, spec);

      await api.details({ conversationId: record.conversationId }, context);

      return backgroundNotice(record, 'is working');
    }

    const child = await foregroundChild(api, context, spec);

    await api.details({ conversationId: child }, context);

    return textOutput(
      nestedNote(args.background, await runChild(api, context, spec.owner, child, args.assignment)),
    );
  };
