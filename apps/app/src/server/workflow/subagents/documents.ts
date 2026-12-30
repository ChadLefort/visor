import { defineDoc, InboxDoc, UsageDoc } from '@earendil-works/pi-durable';
import type { ConversationId, TaskId, Tx, UsageState } from '@earendil-works/pi-durable';
import type { StageAgentProgress, StageAgentRecord } from '@visor/shared/agents/stage-agents';
import * as z from 'zod/mini';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { durableId } from '~/server/runtime/durable-ids';
import { taskLive } from '~/server/runtime/harness';

export type StoredAgent = StageAgentRecord & {
  conversationId: ConversationId;
  call?: string;
  task?: string;
  endedAt?: number;
  prompt?: string;
};

// Tidied-up subagents leave `agents` but stay in `retired`, so the session still counts their spend.
// The first `folded` of them are summed into `retiredUsage`, so a snapshot reads one total rather
// than every one's usage.
type AgentsState = {
  agents: Record<string, StoredAgent>;
  retired?: ConversationId[];
  retiredUsage?: UsageState;
  folded?: number;
};

export const AgentsDoc = defineDoc<AgentsState>({
  kind: 'durable.agents',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ agents: {} }),
});

export const AGENT_REPORT_ENTRY = 'durable.agent-report';

export const agentTaskId = (agent: Pick<StoredAgent, 'id' | 'task'>) => agent.task ?? agent.id;

export const agentWorking = async (tx: Tx, agent: Pick<StoredAgent, 'id' | 'status' | 'task'>) =>
  agent.status === 'running' && (await taskLive(tx, durableId<TaskId>(Number(agentTaskId(agent)))));

// oxlint-disable-next-line visor/comments
/**
 * A subagent stays `running` in its record until its hand_off call, or its background reporter,
 * finishes. When that task is stopped or fails first, the record never moves on, so the task's own
 * state decides.
 */
const agentStatus = async (tx: Tx, agent: Pick<StoredAgent, 'id' | 'status' | 'task'>) => {
  if (agent.status !== 'running') return agent.status;

  return (await agentWorking(tx, agent)) ? agent.status : 'blocked';
};

const STATUS_LABELS: Record<StageAgentProgress['status'], string> = {
  running: 'Working',
  reported: 'Result ready',
  blocked: 'Blocked',
};

export const publicAgent = async (tx: Tx, stored: StoredAgent): Promise<StageAgentProgress> => {
  const {
    conversationId: _conversationId,
    call: _call,
    task: _task,
    endedAt: _endedAt,
    prompt: _prompt,
    ...agent
  } = stored;

  const status = await agentStatus(tx, stored);

  return { ...agent, status, statusLabel: STATUS_LABELS[status] };
};

export const publicAgents = async (tx: Tx, owner: ConversationId) => {
  const stored = Object.values((await tx.doc(AgentsDoc, owner)).agents).toReversed();

  const agents = await Promise.all(
    stored.map(async (record) => ({
      agent: await publicAgent(tx, record),
      endedAt: record.endedAt ?? 0,
    })),
  );

  return agents
    .toSorted(
      (first, second) =>
        Number(second.agent.status === 'running') - Number(first.agent.status === 'running') ||
        second.endedAt - first.endedAt,
    )
    .map(({ agent }) => agent);
};

const AgentReportSchema = z.object({ agent: z.string() });

const queuedReports = async (tx: Tx, owner: ConversationId) =>
  new Set(
    (await tx.doc(InboxDoc, owner)).items.flatMap((item) => {
      const report =
        item.entry?.kind === AGENT_REPORT_ENTRY
          ? AgentReportSchema.safeParse(item.entry.data).data
          : undefined;

      return report ? [report.agent] : [];
    }),
  );

type Counters = UsageState['models'][string];

// Pi Durable's own sum of two usages, which it doesn't export.
const addCounters = (total: Counters, usage: Readonly<Counters>) => {
  total.input += usage.input;
  total.output += usage.output;
  total.cacheRead += usage.cacheRead;
  total.cacheWrite += usage.cacheWrite;
  total.totalTokens += usage.totalTokens;

  if (usage.cacheWrite1h !== undefined) {
    total.cacheWrite1h = (total.cacheWrite1h ?? 0) + usage.cacheWrite1h;
  }

  if (usage.imageOutput !== undefined) {
    total.imageOutput = (total.imageOutput ?? 0) + usage.imageOutput;
  }

  if (usage.reasoning !== undefined) total.reasoning = (total.reasoning ?? 0) + usage.reasoning;

  total.cost.input += usage.cost.input;
  total.cost.output += usage.cost.output;
  total.cost.cacheRead += usage.cost.cacheRead;
  total.cost.cacheWrite += usage.cost.cacheWrite;
  total.cost.total += usage.cost.total;
};

const addUsage = (total: UsageState, usage: Readonly<UsageState>) => {
  for (const bucket of ['models', 'tools'] as const) {
    for (const [key, counters] of Object.entries(usage[bucket])) {
      const known = Object.hasOwn(total[bucket], key) ? total[bucket][key] : undefined;

      if (known) addCounters(known, counters);
      else total[bucket][key] = { ...counters, cost: { ...counters.cost } };
    }
  }
};

const foldRetired = async (tx: Tx, owner: ConversationId) => {
  const doc = await tx.doc(AgentsDoc, owner);
  const retired = doc.retired ?? [];
  const folded = doc.folded ?? 0;

  if (retired.length <= folded) return;

  doc.retiredUsage ??= { models: {}, tools: {} };

  for (const id of retired.slice(folded)) addUsage(doc.retiredUsage, await tx.doc(UsageDoc, id));

  doc.folded = retired.length;
};

export const clearFinishedAgents = async (tx: Tx, owner: ConversationId) => {
  const doc = await tx.doc(AgentsDoc, owner);
  const queued = await queuedReports(tx, owner);
  let cleared = 0;

  for (const [key, agent] of Object.entries(doc.agents)) {
    if (queued.has(agent.id) || (await agentWorking(tx, agent))) continue;

    delete doc.agents[key];
    doc.retired = [...(doc.retired ?? []), agent.conversationId];
    cleared++;
  }

  await foldRetired(tx, owner);

  return cleared;
};

export const backgroundAgentsWorking = async (tx: Tx, owner: ConversationId) => {
  const agents = Object.values((await tx.doc(AgentsDoc, owner)).agents);

  if (!agents.length) return [];

  const names: string[] = [];
  const queued = await queuedReports(tx, owner);

  for (const agent of agents) {
    if (agent.background && (queued.has(agent.id) || (await agentWorking(tx, agent)))) {
      names.push(agent.agentName ?? `the ${agent.role}`);
    }
  }

  return names;
};

export const backgroundAgentTasks = async (tx: Tx, owner: ConversationId) => {
  const tasks: TaskId[] = [];

  for (const agent of Object.values((await tx.doc(AgentsDoc, owner)).agents)) {
    if (agent.background && (await agentWorking(tx, agent))) {
      tasks.push(durableId<TaskId>(Number(agentTaskId(agent))));
    }
  }

  return tasks;
};

export const readSubagentUsage = async (tx: Tx, owner: ConversationId) => {
  const { agents, retired = [], retiredUsage, folded = 0 } = await tx.doc(AgentsDoc, owner);
  const usage = retiredUsage ? [retiredUsage] : [];

  for (const id of [
    ...Object.values(agents).map((agent) => agent.conversationId),
    ...retired.slice(folded),
  ]) {
    usage.push(await tx.doc(UsageDoc, id));
  }

  return usage;
};

export const agentConversations = ({ agents, retired = [] }: AgentsState) => [
  ...Object.values(agents).map((agent) => agent.conversationId),
  ...retired,
];

export const subagentConversations = async (tx: Tx, owner: ConversationId) =>
  agentConversations(await tx.doc(AgentsDoc, owner));
