import type { Context } from '@earendil-works/chord/context';
import { ConversationIdle, defineTask, LiveDoc } from '@earendil-works/pi-durable';
import type {
  ConversationId,
  DocumentReader,
  RunningTask,
  TaskId,
  TaskRuntime,
  ToolExecutionApi,
  Tx,
} from '@earendil-works/pi-durable';
import { hasStages, modelReference } from '@visor/shared/types';

import { configureModel } from '~/server/models/agent-model';
import { durableId } from '~/server/runtime/durable-ids';
import { abortTask, startBackgroundTask } from '~/server/runtime/harness';

import { ItemDoc } from '../documents';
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
  taskId?: string,
) => {
  const record = (await tx.doc(AgentsDoc, owner)).agents[id];

  if (!record || (taskId && agentTaskId(record) !== taskId)) return;

  record.status = answered ? 'reported' : 'blocked';
  record.summary = text.slice(0, 2000);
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

    await settleRecord(tx, owner, String(api.taskId), answered, text, String(api.taskId));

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
        await settleRecord(tx, owner, id, answered, report, String(reporter.id));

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

        await settleRecord(tx, owner, agentId, answered, text, String(task.id));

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

const applyResumeModel = async (tx: Tx, record: StoredAgent, resolved?: ResolvedModel) => {
  if (!resolved) return;

  await configureModel(tx, record.conversationId, {
    model: resolved.model,
    thinkingLevel: resolved.thinkingLevel,
  });
  record.model = modelReference(resolved.model.provider, resolved.model.modelId);
  record.thinking = resolved.thinkingLevel;
};

const wakeOwnerItem = async (tx: Tx, owner: ConversationId) => {
  const item = (await tx.doc(ItemDoc, owner)).item;

  if (item && (item.status === 'stopped' || item.status === 'blocked')) {
    item.status = 'running';
    delete item.blocker;
  }

  return item;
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
  const { owner, id, call, resolved } = options;
  const agents = (await tx.doc(AgentsDoc, owner)).agents;
  const record = Object.hasOwn(agents, id) ? agents[id] : undefined;

  if (!record) throw options.onMissing(Object.values(agents));

  if (options.callerConversationId && record.conversationId === options.callerConversationId) {
    throw new Error("A subagent can't resume itself.");
  }

  if (record.call === call) return { kind: 'resumed' as const, record: { ...record } };

  const delivery = await activeDelivery(tx, record);

  if (record.council) {
    const refusal = options.onCouncil(delivery !== 'done');

    if (refusal) throw refusal;
  }

  await applyResumeModel(tx, record, resolved);

  if (delivery !== 'done') return { kind: 'steer' as const, delivery, record: { ...record } };

  const item = await wakeOwnerItem(tx, owner);

  if (item && hasStages(item)) record.stage = item.stage;

  record.status = 'running';
  record.call = call;
  delete record.summary;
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
