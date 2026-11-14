import {
  type ConversationId,
  defineDoc,
  InboxDoc,
  type TaskId,
  type Tx,
  UsageDoc,
  type UsageState,
} from '@earendil-works/pi-durable';
import type { StageAgentProgress } from '@visor/shared/stage-agents';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';

export type StoredAgent = StageAgentProgress & { conversationId: ConversationId; call?: string };

// Tidied-up subagents leave `agents` but stay in `retired`, so the session still counts their spend.
// The first `folded` of them are summed into `retiredUsage`, so a snapshot reads one total rather
// than every one's usage.
export const AgentsDoc = defineDoc<{
  agents: Record<string, StoredAgent>;
  retired?: ConversationId[];
  retiredUsage?: UsageState;
  folded?: number;
}>({
  kind: 'durable.agents',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ agents: {} }),
});

export const AGENT_REPORT_ENTRY = 'durable.agent-report';

const LIVE_TASK = ['pending', 'running', 'waiting', 'sleeping'];

/** Whether a subagent is still working: its record says so and the task behind it is alive. */
export const agentWorking = async (tx: Tx, agent: Pick<StageAgentProgress, 'id' | 'status'>) => {
  if (agent.status !== 'running') return false;

  const task = await tx.task(Number(agent.id) as TaskId);

  return Boolean(task && LIVE_TASK.includes(task.state.status));
};

/**
 * A subagent stays `running` in its record until its delegate call, or its background reporter,
 * finishes. When that task is stopped or fails first, the record never moves on, so the task's own
 * state decides.
 */
export const agentStatus = async (tx: Tx, agent: Pick<StageAgentProgress, 'id' | 'status'>) => {
  if (agent.status !== 'running') return agent.status;

  return (await agentWorking(tx, agent)) ? agent.status : 'blocked';
};

const queuedReports = async (tx: Tx, owner: ConversationId) =>
  new Set(
    (await tx.doc(InboxDoc, owner)).items.flatMap((item) => {
      const data = item.entry?.kind === AGENT_REPORT_ENTRY ? item.entry.data : undefined;

      return data && typeof data === 'object' && 'agent' in data ? [String(data.agent)] : [];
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

  if (usage.cacheWrite1h !== undefined)
    total.cacheWrite1h = (total.cacheWrite1h ?? 0) + usage.cacheWrite1h;

  if (usage.reasoning !== undefined) total.reasoning = (total.reasoning ?? 0) + usage.reasoning;

  total.cost.input += usage.cost.input;
  total.cost.output += usage.cost.output;
  total.cost.cacheRead += usage.cost.cacheRead;
  total.cost.cacheWrite += usage.cost.cacheWrite;
  total.cost.total += usage.cost.total;
};

const addUsage = (total: UsageState, usage: Readonly<UsageState>) => {
  for (const bucket of ['models', 'tools'] as const)
    for (const [key, counters] of Object.entries(usage[bucket])) {
      const known = Object.hasOwn(total[bucket], key) ? total[bucket][key] : undefined;

      if (known) addCounters(known, counters);
      else total[bucket][key] = { ...counters, cost: { ...counters.cost } };
    }
};

// Retired subagents are done, so what they spent no longer changes.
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
  const names: string[] = [];
  const queued = await queuedReports(tx, owner);

  for (const agent of Object.values((await tx.doc(AgentsDoc, owner)).agents))
    if (agent.background && (queued.has(agent.id) || (await agentWorking(tx, agent))))
      names.push(agent.agentName ?? `the ${agent.role}`);

  return names;
};

/**
 * What the conversation's subagents spent: those it has now, the retired ones not folded yet, and
 * the folded total.
 */
export const readSubagentUsage = async (tx: Tx, owner: ConversationId) => {
  const { agents, retired = [], retiredUsage, folded = 0 } = await tx.doc(AgentsDoc, owner);
  const usage = retiredUsage ? [retiredUsage] : [];

  for (const id of [
    ...Object.values(agents).map((agent) => agent.conversationId),
    ...retired.slice(folded),
  ])
    usage.push(await tx.doc(UsageDoc, id));

  return usage;
};

/** Every subagent conversation the owner has had, retired ones included. */
export const subagentConversations = async (tx: Tx, owner: ConversationId) => {
  const { agents, retired = [] } = await tx.doc(AgentsDoc, owner);

  return [...Object.values(agents).map((agent) => agent.conversationId), ...retired];
};
