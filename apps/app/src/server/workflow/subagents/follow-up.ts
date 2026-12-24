import type { Context } from '@earendil-works/chord/context';
import { AgentDoc, ConversationIdle, defineTask, LiveDoc } from '@earendil-works/pi-durable';
import type {
  AgentChange,
  ConversationId,
  DocumentReader,
  RunningTask,
  TaskId,
  TaskRuntime,
  ToolExecutionApi,
  Tx,
} from '@earendil-works/pi-durable';
import { hasStages } from '@visor/shared/chats/ticket';
import { modelReference } from '@visor/shared/models/model-options';
import type { WorkflowOf } from '@visor/shared/workflow/workflow-config';
import { stageRefusal } from '@visor/shared/workflow/workflow-policy';

import { configureModel } from '~/server/models/agent-model';
import { durableId } from '~/server/runtime/durable-ids';
import { abortTask, startBackgroundTask } from '~/server/runtime/harness';

import { ItemDoc } from '../documents';
import type { StoredItem } from '../documents';
import { itemWorkflow } from '../item-workflow';
import type { resolveAgentModel } from './agent-catalog';
import { AGENT_REPORT_ENTRY, AgentsDoc, agentTaskId, agentWorking } from './documents';
import type { StoredAgent } from './documents';
import { answerText } from './ending';

export const settleRecord = async (
  tx: Tx,
  owner: ConversationId,
  id: string,
  answered: boolean,
  text: string,
  endedAt: number,
  taskId?: string,
) => {
  const record = (await tx.doc(AgentsDoc, owner)).agents[id];

  if (!record || (taskId && agentTaskId(record) !== taskId)) return;

  record.status = answered ? 'reported' : 'blocked';
  record.summary = text.slice(0, 2000);
  record.endedAt = endedAt;
};

export const nameOf = (agent: Pick<StoredAgent, 'agentName' | 'role'>) =>
  agent.agentName ?? `The ${agent.role}`;

export const assign = async (
  reader: Pick<ToolExecutionApi, 'conversation'>,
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

export const runChild = async (
  api: ToolExecutionApi,
  context: Context,
  owner: ConversationId,
  child: ConversationId,
  assignment: string,
) => {
  const settled = await assign(api, child, assignment, `delegate:${api.taskId}`, context);

  return api.commit(async (tx) => {
    const { answered, text } = await answerText(tx, child, settled);

    await settleRecord(
      tx,
      owner,
      String(api.taskId),
      answered,
      text,
      api.now(),
      String(api.taskId),
    );

    return text;
  }, context);
};

// oxlint-disable-next-line visor/comments
// Pi Durable keeps ownership on the original creation task across resumes, so abort the child explicitly.
const abortActiveChild = async <
  I extends { owner: ConversationId; agentId?: string },
  S extends { phase: string },
  R,
  H extends object,
>(
  task: RunningTask<I, S, R>,
  runtime: TaskRuntime<I, S, R, H>,
  context: Context,
) => {
  const id = task.input.agentId ?? String(task.id);
  const record = (await runtime.snapshot(AgentsDoc, task.input.owner, context))?.agents[id];

  if (record && agentTaskId(record) === String(task.id)) {
    await (await runtime.conversation(record.conversationId, context))?.abort(context);
  }

  await abortTask(task, runtime, context);
};

type ReporterInput = {
  owner: ConversationId;
  assignment: string;
  name: string;
  agentId?: string;
};

type ReporterState = { phase: 'deliver' } | { phase: 'report'; report: string; answered: boolean };

const reportContent = (name: string, id: string, report: string, answered: boolean) =>
  answered
    ? `${name} (id ${id}) finished its background assignment and reports:\n\n${report}`
    : `${name} (id ${id}) ended its background assignment without an answer:\n\n${report}`;

const childConversation = async (
  read: DocumentReader,
  owner: ConversationId,
  id: string,
  context: Context,
) => {
  const child = (await read.snapshot(AgentsDoc, owner, context))?.agents[id]?.conversationId;

  if (!child) throw new Error('The subagent record is missing.');

  return child;
};

export const SubagentReporter = defineTask<ReporterInput, ReporterState, null>({
  name: 'durable.subagent-reporter',
  version: 2,
  initial: () => ({ phase: 'deliver' }),
  phases: {
    deliver: async (reporter, runtime, context) => {
      const { owner, assignment } = reporter.input;
      const id = reporter.input.agentId ?? String(reporter.id);
      const child = await childConversation(runtime, owner, id, context);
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
      const id = reporter.input.agentId ?? String(reporter.id);
      const { report, answered } = reporter.state.checkpoint;
      const parent = await runtime.conversation(runtime.conversationId, context);

      await parent?.submit(
        {
          type: 'input',
          content: reportContent(name, id, report, answered),
          whenBusy: 'followUp',
          requestId: `delegate-report:${reporter.id}`,
          entry: { kind: AGENT_REPORT_ENTRY, data: { agent: id, name } },
        },
        context,
      );

      await runtime.commit(async (tx) => {
        await settleRecord(tx, owner, id, answered, report, runtime.now(), String(reporter.id));

        return { status: 'terminal', outcome: { status: 'completed', result: null } } as const;
      }, context);
    },
  },
  abort: abortActiveChild,
});

const SubagentRun = defineTask<
  { owner: ConversationId; agentId: string; assignment: string },
  { phase: 'run' },
  string
>({
  name: 'durable.subagent-run',
  version: 1,
  initial: () => ({ phase: 'run' }),
  phases: {
    run: async (task, runtime, context) => {
      const { owner, agentId, assignment } = task.input;
      const child = await childConversation(runtime, owner, agentId, context);
      const settled = await assign(runtime, child, assignment, `delegate:${task.id}`, context);

      await runtime.commit(async (tx) => {
        const { answered, text } = await answerText(tx, child, settled);

        await settleRecord(tx, owner, agentId, answered, text, runtime.now(), String(task.id));

        return { status: 'terminal', outcome: { status: 'completed', result: text } } as const;
      }, context);
    },
  },
  abort: abortActiveChild,
});

export const subagentTasks = [SubagentReporter, SubagentRun];

const reporterPhase = (state: unknown) => {
  if (typeof state !== 'object' || state === null || !('checkpoint' in state)) return undefined;

  const { checkpoint } = state;

  return typeof checkpoint === 'object' && checkpoint !== null && 'phase' in checkpoint
    ? checkpoint.phase
    : undefined;
};

const activeDelivery = async (
  tx: Tx,
  record: StoredAgent,
): Promise<'live' | 'starting' | 'done'> => {
  if (!(await agentWorking(tx, record))) return 'done';

  if ((await tx.doc(LiveDoc, record.conversationId)).run) return 'live';

  const taskId = agentTaskId(record);
  const task = await tx.task(durableId<TaskId>(Number(taskId)));

  if (task && task.kind === SubagentReporter.definition.name) {
    if (reporterPhase(task.state) === 'report') return 'done';

    const submitted = await tx.submissionByRequest(record.conversationId, `delegate:${taskId}`);

    if (submitted && (submitted.status === 'done' || submitted.status === 'unanswered')) {
      return 'done';
    }
  }

  return 'starting';
};

type ResolvedModel = NonNullable<Awaited<ReturnType<typeof resolveAgentModel>>>;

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
    ? 'You are read-only: inspect and report. Never edit files, and run only commands that read. Tests, builds and scripts are refused too, so check by reading the code.'
    : 'You may edit the shared worktree. Coordinate with the primary agent and keep to your assignment.';

export const childInstructions = (
  prompt: string | undefined,
  access: { place: string } | { item: StoredItem | null | undefined; readOnly: boolean },
) =>
  [
    prompt,
    SUBAGENT,
    ...('place' in access ? [access.place] : [workplace(access.item), permission(access.readOnly)]),
  ]
    .filter(Boolean)
    .join('\n\n');

export const itemReadOnly = (item: StoredItem | null | undefined, workflowOf: WorkflowOf) =>
  Boolean(item && hasStages(item) && stageRefusal(item, 'mutate', itemWorkflow(workflowOf, item)));

const applyResumeState = async (
  tx: Tx,
  owner: ConversationId,
  item: StoredItem | null | undefined,
  record: StoredAgent,
  options: Pick<FollowUpOptions, 'resolved' | 'workflowOf'>,
) => {
  const { resolved, workflowOf } = options;
  const primary = record.council ? undefined : await tx.doc(AgentDoc, owner);
  const child = record.council ? undefined : await tx.doc(AgentDoc, record.conversationId);

  const instructions = child
    ? childInstructions(record.prompt, { item, readOnly: itemReadOnly(item, workflowOf) })
    : undefined;

  const change: AgentChange = {
    ...(resolved ? { model: resolved.model, thinkingLevel: resolved.thinkingLevel } : {}),
    ...(primary && child && primary.cwd !== child.cwd ? { cwd: primary.cwd ?? null } : {}),
    ...(child && instructions !== undefined && instructions !== child.instructions
      ? { instructions }
      : {}),
  };

  if (Object.keys(change).length > 0) await configureModel(tx, record.conversationId, change);

  if (resolved) {
    record.model = modelReference(resolved.model.provider, resolved.model.modelId);
    record.thinking = resolved.thinkingLevel;
  }
};

const activeCaller = async (tx: Tx, record: StoredAgent | undefined) => {
  if (!record) return undefined;

  const taskId = Number(agentTaskId(record));

  if (!Number.isFinite(taskId) || !(await agentWorking(tx, record))) return undefined;

  return (await tx.task(durableId<TaskId>(taskId)))?.conversationId;
};

const isAncestor = async (
  tx: Tx,
  owner: ConversationId,
  agents: Readonly<Record<string, StoredAgent>>,
  caller: ConversationId,
  target: ConversationId,
) => {
  const byConversation = new Map(
    Object.values(agents).map((agent) => [agent.conversationId, agent]),
  );

  const seen = new Set<ConversationId>();
  const queue: ConversationId[] = [caller];

  while (queue.length > 0) {
    const current = queue.pop();

    if (current === undefined) continue;

    if (current === target) return true;

    if (current === owner || seen.has(current)) continue;

    seen.add(current);

    const creator = (await tx.conversation(current))?.owner?.conversationId;

    if (creator !== undefined) queue.push(creator);

    const runner = await activeCaller(tx, byConversation.get(current));

    if (runner !== undefined) queue.push(runner);
  }

  return false;
};

const wakeOwnerItem = (item: StoredItem | null) => {
  if (item && (item.status === 'stopped' || item.status === 'blocked')) {
    item.status = 'running';
    delete item.blocker;
  }
};

type SubagentMessenger = Pick<ToolExecutionApi, 'conversation'> & {
  commit: <T>(change: (tx: Tx) => Promise<T>, context: Context) => Promise<T>;
};

type FollowUpOptions = {
  owner: ConversationId;
  id: string;
  content: string;
  call: string;
  steerRequestId: string;
  background: boolean;
  ownerTaskId?: TaskId;
  resolved?: ResolvedModel;
  workflowOf: WorkflowOf;
  onMissing: (agents: readonly StoredAgent[]) => Error;
  onCouncil: (running: boolean) => Error | undefined;
  callerConversationId?: ConversationId;
};

const startResumeTask = async (tx: Tx, record: StoredAgent, options: FollowUpOptions) => {
  const { owner, content, background, ownerTaskId } = options;

  if (background) {
    const reporter = await startBackgroundTask(tx, SubagentReporter, {
      owner,
      assignment: content,
      name: nameOf(record),
      agentId: record.id,
    });

    record.task = String(reporter);
    record.background = true;

    return;
  }

  if (ownerTaskId === undefined) throw new Error('Missing foreground task owner.');

  const run = await tx.createTask(
    SubagentRun,
    { owner, agentId: record.id, assignment: content },
    { ownership: { kind: 'task', taskId: ownerTaskId } },
  );

  record.task = String(run);
  delete record.background;
};

const planFollowUp = async (tx: Tx, options: FollowUpOptions) => {
  const { owner, id, call, callerConversationId } = options;
  const agents = (await tx.doc(AgentsDoc, owner)).agents;
  const record = Object.hasOwn(agents, id) ? agents[id] : undefined;

  if (!record) throw options.onMissing(Object.values(agents));

  if (callerConversationId === record.conversationId) {
    throw new Error("A subagent can't resume itself.");
  }

  if (
    callerConversationId &&
    callerConversationId !== owner &&
    (await isAncestor(tx, owner, agents, callerConversationId, record.conversationId))
  ) {
    throw new Error("A subagent can't resume an ancestor.");
  }

  if (record.call === call) return { kind: 'resumed' as const, record: { ...record } };

  const delivery = await activeDelivery(tx, record);

  if (record.council) {
    const refusal = options.onCouncil(delivery !== 'done');

    if (refusal) throw refusal;
  }

  const item = (await tx.doc(ItemDoc, owner)).item;

  await applyResumeState(tx, owner, item, record, options);

  if (delivery !== 'done') return { kind: 'steer' as const, delivery, record: { ...record } };

  wakeOwnerItem(item);

  if (item && hasStages(item)) record.stage = item.stage;

  record.status = 'running';
  record.call = call;
  delete record.summary;
  delete record.endedAt;
  await startResumeTask(tx, record, options);

  return { kind: 'resumed' as const, record: { ...record } };
};

export const followUpSubagent = async (
  runner: SubagentMessenger,
  options: FollowUpOptions,
  context: Context,
) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const plan = await runner.commit((tx) => planFollowUp(tx, options), context);

    if (plan.kind === 'resumed') return plan;

    const child = await runner.conversation(plan.record.conversationId, context);

    if (!child) throw new Error('The subagent conversation is missing.');

    try {
      const submission = await child.submit(
        {
          type: 'input',
          content: options.content,
          requestId: options.steerRequestId,
          whenBusy: 'steer',
          ...(plan.delivery === 'live' ? { whenIdle: 'reject' as const } : {}),
        },
        context,
      );

      return { kind: 'steered' as const, record: plan.record, submission };
    } catch (error) {
      if (error instanceof ConversationIdle && attempt === 0) continue;

      throw error;
    }
  }

  throw new Error('Could not deliver the message to that subagent.');
};
