import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { AgentDoc, defineTask, defineTool, section } from '@earendil-works/pi-durable';
import type {
  AgentChange,
  AgentState,
  ConversationId,
  ConversationOwnership,
  DocumentReader,
  PromptInput,
  Tx,
} from '@earendil-works/pi-durable';
import { bool, obj, opt, str } from '@earendil-works/pi-schema';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { currentToolName, TOOL_NAMES, toolRegistration } from '@visor/shared/tools/tool-catalog';
import { hasStages, modelReference } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';
import { stageRefusal } from '@visor/shared/workflow/workflow-policy';

import { configureModel } from '~/server/models/agent-model';
import { abortTask, startBackgroundTask } from '~/server/runtime/harness';
import { textOutput } from '~/server/tools/text-output';
import { definitionScope } from '~/server/workflow/definition-catalog';
import { itemWorkflow } from '~/server/workflow/item-workflow';

import { ParentDoc, readOwnedItem } from '../documents';
import type { StoredItem } from '../documents';
import { PRIMARY_ONLY } from '../primary-only';
import { loadAgentCatalog, resolveAgentModel, resolveRequestedModel } from './agent-catalog';
import type { AgentDefinition } from './agent-catalog';
import { AGENT_REPORT_ENTRY, AgentsDoc } from './documents';
import type { StoredAgent } from './documents';
import { answerText } from './ending';

const ROLES = ['investigator', 'reviewer', 'implementer'] as const;

type ToolApi = Parameters<Parameters<typeof defineTool>[0]['execute']>[1];

type ToolContext = Parameters<Parameters<typeof defineTool>[0]['execute']>[2];

type ReadSettings = () => Promise<Pick<SettingsValues, 'agentsRoot' | 'workflow' | 'workflows'>>;

type AgentSources = { settings: ReadSettings; profileAgents: string };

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
  api: Pick<ToolApi, 'registry'>,
  inherited: AgentState['tools'],
  definition?: AgentDefinition,
  withheld: readonly string[] = [],
): AgentChange['tools'] => {
  const registered = api.registry.tools().map(({ tool }) => tool);
  const own = definition?.tools && new Set(definition.tools);

  const allowed = Array.isArray(inherited)
    ? new Set(inherited.filter((name) => !own || own.has(name)))
    : own;

  const removed = new Set(
    [
      ...(inherited && !Array.isArray(inherited) ? inherited.remove : []),
      ...(definition?.disallowedTools ?? []),
      ...Object.keys(PRIMARY_ONLY),
      ...withheld,
    ].map(currentToolName),
  );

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

const foregroundChild = (api: ToolApi, context: ToolContext, spec: ChildSpec) =>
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

export const settleRecord = async (
  tx: Tx,
  owner: ConversationId,
  id: string,
  answered: boolean,
  text: string,
) => {
  const record = (await tx.doc(AgentsDoc, owner)).agents[id];

  if (!record) return;

  record.status = answered ? 'reported' : 'blocked';
  record.summary = text.slice(0, 2000);
};

// The child works on its assignment; its answer comes once the run settles. The request's id keeps
// a rerun from asking twice.
export const assign = async (
  reader: Pick<ToolApi, 'conversation'>,
  child: ConversationId,
  assignment: string,
  requestId: string,
  context: Context,
) => {
  const conversation = await reader.conversation(child, context);

  if (!conversation) throw new Error('The subagent conversation is missing.');

  const request = { type: 'input' as const, content: assignment, requestId };

  return (await conversation.submit(request, context)).wait(context);
};

const runChild = async (
  api: ToolApi,
  context: ToolContext,
  owner: ConversationId,
  child: ConversationId,
  assignment: string,
) => {
  const settled = await assign(api, child, assignment, `delegate:${api.taskId}`, context);

  return api.commit(async (tx) => {
    const { answered, text } = await answerText(tx, child, settled);

    await settleRecord(tx, owner, String(api.taskId), answered, text);

    return text;
  }, context);
};

type ReporterInput = {
  owner: ConversationId;
  assignment: string;
  name: string;
};

type ReporterState = { phase: 'deliver' } | { phase: 'report'; report: string; answered: boolean };

// The first paragraph is for the model; the transcript shows what follows it.
const reportContent = (name: string, report: string, answered: boolean) =>
  answered
    ? `${name} finished its background assignment and reports:\n\n${report}`
    : `${name} ended its background assignment without an answer:\n\n${report}`;

const SubagentReporter = defineTask<ReporterInput, ReporterState, null>({
  name: 'durable.subagent-reporter',
  version: 2,
  initial: () => ({ phase: 'deliver' }),
  phases: {
    deliver: async (reporter, runtime, context) => {
      const { owner, assignment } = reporter.input;

      const child = (await runtime.snapshot(AgentsDoc, owner, context))?.agents[String(reporter.id)]
        ?.conversationId;

      if (!child) throw new Error('The background subagent record is missing.');

      const settled = await assign(runtime, child, assignment, `delegate:${reporter.id}`, context);

      await runtime.commit(async (tx) => {
        const { answered, text } = await answerText(tx, child, settled);

        return {
          status: 'running',
          checkpoint: { phase: 'report', report: text, answered },
        } as const;
      }, context);
    },
    report: async (reporter, runtime, context) => {
      const { owner, name } = reporter.input;
      const { report, answered } = reporter.state.checkpoint;
      const parent = await runtime.conversation(runtime.conversationId, context);

      await parent?.submit(
        {
          type: 'input',
          content: reportContent(name, report, answered),
          whenBusy: 'followUp',
          requestId: `delegate-report:${reporter.id}`,
          entry: { kind: AGENT_REPORT_ENTRY, data: { agent: String(reporter.id), name } },
        },
        context,
      );

      await runtime.commit(async (tx) => {
        await settleRecord(tx, owner, String(reporter.id), answered, report);

        return { status: 'terminal', outcome: { status: 'completed', result: null } } as const;
      }, context);
    },
  },
  abort: abortTask,
});

export const subagentTasks = [SubagentReporter];

const startBackground = (api: ToolApi, context: ToolContext, spec: ChildSpec) =>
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
      "The agents you can name in delegate's `agent`, global ones and the project's .visor/agents and .pi/agents together, a project's replacing a global one of the same name:",
      ...enabled.map(agentLine),
    ].join('\n');
  } catch (error) {
    return `The owner's agent definitions didn't load, so delegate only to a general helper, without \`agent\`: ${error instanceof Error ? error.message : 'Visor could not read them.'}`;
  }
};

export const createAgentsSection = (sources: AgentSources) =>
  section('agents', async (input, context) =>
    input.agent.tools.some((tool) => tool.name === TOOL_NAMES.delegate)
      ? agentsText(input, context, sources)
      : undefined,
  );

export const childModel = async (
  api: Pick<ToolApi, 'models'>,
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

const DELEGATE_PARAMETERS = obj({
  role: StringEnum(ROLES),
  assignment: str({ minLength: 1, maxLength: 20_000 }),
  agent: opt(str({ minLength: 1, maxLength: 120 })),
  background: opt(bool()),
  model: opt(
    str({
      minLength: 3,
      maxLength: 300,
      description: 'provider/model or provider/model:level, like anthropic/claude-opus-5-5:high.',
    }),
  ),
});

export const stageReadOnly = async (
  item: StoredItem | undefined,
  sources: Pick<AgentSources, 'settings'>,
) =>
  Boolean(
    item &&
    hasStages(item) &&
    stageRefusal(item, 'mutate', itemWorkflow(workflowLookup(await sources.settings()), item)),
  );

export const createDelegateTool = (sources: AgentSources) =>
  defineTool({
    ...toolRegistration('delegate'),
    description:
      'Hand a self-contained assignment to a subagent that shares this ticket worktree. Delegates inherit the parent stage restrictions and any tools allowed by their agent definition, except that only you report or change the stage, prepare the workspace, ask the owner and start chats: prepare the workspace first when the assignment needs the worktree or its services. If a subagent ends without an answer, the result says what ended it. Name one of the agents your instructions list, or omit it for a general helper. By default you wait for its answer. With background: true it works on its own and this returns at once: keep going or end your turn, and its report arrives later as a message. A stage cannot finish until every background subagent has reported. Nested background requests run in the foreground so their answer returns to the delegating parent.\n\nPass `model` whenever the owner wants the subagent on a particular model; it wins over the agent\'s own. The owner names one as @provider/model or @provider/model:level, which is exactly what to pass, or in words, like "have the Reviewer use Opus" or "Sonnet with high thinking": pick the matching provider/model, and :level when they name one, from the models your instructions list. Without it, the agent\'s own model applies, or yours.',
    parameters: DELEGATE_PARAMETERS,
    replay: 'safe',
    execute: async (args, api, context) => {
      const { owner, item, catalog } = await catalogFor(api, api.conversationId, context, sources);

      const definition = args.agent
        ? catalog.definitions.find(
            (candidate) => candidate.name === args.agent && candidate.enabled,
          )
        : undefined;

      if (args.agent && !definition) throw new Error(`No enabled agent is named ${args.agent}.`);

      const inherited = await api.snapshot(AgentDoc, api.conversationId, context);

      const resolved = await childModel(api, definition, inherited, args.model);

      const spec = {
        args,
        readOnly: await stageReadOnly(item, sources),
        owner,
        item,
        definition,
        resolved,
        cwd: inherited?.cwd,
        tools: toolsFor(api, inherited?.tools, definition),
      };

      if (args.background && owner === api.conversationId) {
        const record = await startBackground(api, context, spec);
        const name = definition?.name ?? `The ${args.role}`;

        await api.details({ conversationId: record.conversationId }, context);

        const text = `${name} is working in the background. Its report arrives as a message when it finishes; keep going or end your turn to wait for it.`;

        return textOutput(text);
      }

      const child = await foregroundChild(api, context, spec);

      await api.details({ conversationId: child }, context);

      const answer = await runChild(api, context, owner, child, args.assignment);

      const text = args.background
        ? `This nested background request ran in the foreground so its answer reaches you.\n\n${answer}`
        : answer;

      return textOutput(text);
    },
  });
