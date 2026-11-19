// A council's members: each worker, reviewer or Apply runs as a task of its own, which the
// coordinator starts all at once per role and waits on.
import type { Context } from '@earendil-works/chord/context';
import {
  AssistantEntry,
  type ConversationId,
  type Cursor,
  defineTask,
  type TaskId,
  type TaskRuntime,
  ToolResultEntry,
  type Tx,
  UsageDoc,
} from '@earendil-works/pi-durable';
import {
  APPLY_SLOT,
  type CouncilMember,
  type CouncilPhase,
  type CouncilSlot,
} from '@visor/shared/council';

import { abortTask } from '@/server/runtime/harness';
import { readTranscript } from '@/server/runtime/snapshot/snapshot';
import {
  agentRecord,
  assign,
  type ChildSpec,
  createChild,
  settleRecord,
  toolsFor,
} from '@/server/workflow/subagents/delegation';
import { AgentsDoc } from '@/server/workflow/subagents/documents';
import { answerText } from '@/server/workflow/subagents/ending';

import {
  CouncilDoc,
  findRun,
  isWorking,
  readRun,
  type StoredCouncilRun,
  type StoredMember,
} from './documents';
import {
  applierAssignment,
  compactDigest,
  reviewerAssignment,
  sharedTask,
  workerAssignment,
  type WorkerOutput,
  workerPlace,
} from './prompts';
import type { CoordinatorInput } from './proposal';
import {
  type ConversationSources,
  conversationSources,
  type CouncilDependencies,
  resolveSlot,
} from './sources';

export type Role = CouncilMember['role'];

/** Reviewers, and every member of a review council, only read, whatever the stage allows. */
const WRITING_TOOLS = ['edit', 'write'];

/**
 * No member starts agents or chats: one it started wouldn't be a member, so it would escape what
 * its council lets it change.
 */
const STARTING_TOOLS = ['delegate', 'start_chat', 'cron_save', 'cron_run'];

type MemberInput = { owner: ConversationId; run: string; member: number; assignment: string };

// Its turns, tool calls and output tokens, read once it settles.
const memberStats = async (tx: Tx, child: ConversationId) => {
  let turns = 0;
  let tools = 0;
  let cursor: Cursor | undefined;

  do {
    const page = await tx.scanEntries({ conversationId: child }, 100, cursor);

    for (const entry of page.items)
      if (AssistantEntry.is(entry)) turns++;
      else if (ToolResultEntry.is(entry)) tools++;

    cursor = page.next;
  } while (cursor);

  const usage = await tx.doc(UsageDoc, child);
  const tokens = Object.values(usage.models).reduce((sum, model) => sum + model.output, 0);

  return { turns, tools, tokens };
};

/**
 * One worker or reviewer: it works on its assignment in a conversation of its own, then records
 * its answer, or what ended it without one, on its run and its subagent record.
 */
export const MemberTask = defineTask<MemberInput, { phase: 'work' }, null>({
  name: 'durable.council-member',
  version: 1,
  initial: () => ({ phase: 'work' }),
  phases: {
    work: async (task, runtime, context) => {
      const { owner, run, member, assignment } = task.input;
      const id = String(task.id);
      const child = (await runtime.snapshot(AgentsDoc, owner, context))?.agents[id]?.conversationId;

      if (!child) throw new Error('The council member record is missing.');

      const settled = await assign(runtime, child, assignment, `council:${run}:${member}`, context);

      await runtime.commit(async (tx) => {
        const { answered, text } = await answerText(tx, child, settled);

        await settleRecord(tx, owner, id, answered, text);

        const stored = findRun((await tx.doc(CouncilDoc, owner)).runs, run)?.members[member];

        if (stored?.state === 'running')
          Object.assign(stored, await memberStats(tx, child), {
            state: answered ? 'done' : 'failed',
            endedAt: runtime.now(),
            ...(answered ? { output: text } : { error: text.slice(0, 2000) }),
          });

        return { status: 'terminal', outcome: { status: 'completed', result: null } } as const;
      }, context);
    },
  },
  abort: abortTask,
});

export type CoordinatorState =
  | { phase: 'workers' }
  | { phase: 'reviewers' }
  | { phase: 'report' }
  | { phase: 'land' }
  | { phase: 'finish' };

export type Runtime = TaskRuntime<CoordinatorInput, CoordinatorState, null, object>;

type Planned =
  { index: number; error: string } | { index: number; spec: ChildSpec; assignment: string };

type PlanInput = {
  run: StoredCouncilRun;
  sources: ConversationSources;
  task: string;
  digest: string;
  /** Every member, each worker with its saved changes. */
  members: readonly WorkerOutput[];
};

// Apply runs as a general helper when the lineup names no agent for it.
const slotOf = ({ lineup }: StoredCouncilRun, member: StoredMember): CouncilSlot | undefined =>
  member.role === 'apply'
    ? (lineup.apply ?? { id: APPLY_SLOT, count: 1 })
    : [...lineup.workers, ...lineup.reviewers].find((each) => each.id === member.slot);

const assignmentOf = (
  { run, task, digest, members }: PlanInput,
  member: StoredMember,
  slot: CouncilSlot,
) => {
  if (member.role === 'worker') return workerAssignment(task, slot, run.request, digest);

  if (member.role === 'apply')
    return applierAssignment({ task, request: run.request }, members, slot);

  return reviewerAssignment(
    { task, request: run.request, ...(run.lineup.digest ? { digest } : {}) },
    members.filter((each) => each.role === 'worker'),
    slot,
  );
};

const CHILD_ROLES: Record<Role, ChildSpec['args']['role']> = {
  worker: 'investigator',
  reviewer: 'reviewer',
  apply: 'implementer',
};

// Where a member works and what it may change: a worker of a council that makes changes its own
// worktree, Apply the primary's, and the rest nothing.
const accessOf = (member: StoredMember, { run, sources }: PlanInput) => {
  if (member.worktree)
    return {
      cwd: member.worktree,
      readOnly: false,
      place: workerPlace(member.worktree),
      withheld: STARTING_TOOLS,
    };

  return member.role === 'apply'
    ? { cwd: run.primary ?? sources.agent?.cwd, readOnly: false, withheld: STARTING_TOOLS }
    : {
        cwd: sources.agent?.cwd,
        readOnly: true,
        withheld: [...WRITING_TOOLS, ...STARTING_TOOLS],
      };
};

// What a member starts with: its definition, model, tools and assignment, or why it can't start.
const planMember = async (runtime: Runtime, input: PlanInput, index: number): Promise<Planned> => {
  const { sources } = input;
  const member = input.run.members[index]!;
  const slot = slotOf(input.run, member);

  if (!slot) return { index, error: 'Its slot is missing from the lineup.' };

  try {
    const { definition, resolved } = await resolveSlot(
      runtime.models,
      slot,
      sources.agents,
      sources.agent,
    );

    const assignment = assignmentOf(input, member, slot);
    const { withheld, ...access } = accessOf(member, input);

    const spec: ChildSpec = {
      args: { role: CHILD_ROLES[member.role], assignment },
      owner: runtime.conversationId,
      item: sources.item,
      definition,
      resolved,
      ...access,
      tools: toolsFor(runtime, sources.agent?.tools, definition, withheld),
    };

    return { index, spec, assignment };
  } catch (error) {
    return { index, error: (error as Error).message };
  }
};

// Starts one planned member: its task, which the coordinator owns, the conversation its task
// owns, and its subagent record, which the Council panel shows instead of Agents.
const startMember = async (
  tx: Tx,
  runtime: Runtime,
  run: StoredCouncilRun,
  plan: Extract<Planned, { spec: ChildSpec }>,
) => {
  const owner = runtime.conversationId;
  const member = run.members[plan.index]!;

  const id = await tx.createTask(
    MemberTask,
    { owner, run: run.id, member: plan.index, assignment: plan.assignment },
    { ownership: { kind: 'task', taskId: runtime.taskId } },
  );

  const child = await createChild(tx, plan.spec, { kind: 'task', taskId: id });
  const record = agentRecord(plan.spec, String(id), child);

  (await tx.doc(AgentsDoc, owner)).agents[String(id)] = {
    ...record,
    assignment: run.request.slice(0, 500),
    background: true,
    council: run.id,
  };

  Object.assign(member, {
    agent: String(id),
    state: 'running',
    startedAt: runtime.now(),
    ...(record.agentName ? { agentName: record.agentName } : {}),
    ...(record.model ? { model: record.model } : {}),
    ...(record.thinking ? { thinking: record.thinking } : {}),
  });

  return id;
};

/** The run's members, each worker with its saved changes to read. */
const withPatches = (members: readonly StoredMember[]): Promise<WorkerOutput[]> =>
  Promise.all(
    members.map(async (member) =>
      member.patch
        ? {
            ...member,
            patchText: await Bun.file(member.patch)
              .text()
              .catch(() => ''),
          }
        : member,
    ),
  );

const PHASES: Record<Role, CouncilPhase> = {
  worker: 'workers',
  reviewer: 'reviewers',
  apply: 'apply',
};

/**
 * Starts the members of one role, all at once, and waits for every one to settle before the next
 * phase. One that can't start fails on its own; the rest still start.
 */
export const startRole = async (
  dependencies: CouncilDependencies,
  runtime: Runtime,
  { run: runId }: CoordinatorInput,
  role: Role,
  next: CoordinatorState,
  context: Context,
) => {
  const owner = runtime.conversationId;
  const run = await readRun(runtime, runId, context);
  const sources = await conversationSources(dependencies, owner);

  const messages = await dependencies
    .harness()
    .commit(async (tx) => (await readTranscript(tx, owner)).messages, dependencies.context);

  const input = {
    run,
    sources,
    task: sharedTask(run.body, run.request),
    digest: compactDigest(messages),
    members: await withPatches(run.members),
  };

  // A member that failed before it could start, like a worker without a worktree, stays failed.
  const planned = await Promise.all(
    run.members.flatMap((member, index) =>
      member.role === role && member.state === 'waiting' ? [planMember(runtime, input, index)] : [],
    ),
  );

  await runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, owner)).runs, run.id);

    if (!stored || !isWorking(stored))
      return { status: 'terminal', outcome: { status: 'completed', result: null } } as const;

    stored.phase = PHASES[role];

    const ids: TaskId[] = [];

    for (const plan of planned)
      if ('spec' in plan) ids.push(await startMember(tx, runtime, stored, plan));
      else Object.assign(stored.members[plan.index]!, { state: 'failed', error: plan.error });

    return ids.length
      ? ({ status: 'waiting', checkpoint: next, on: ids, policy: 'allSettled' } as const)
      : ({ status: 'running', checkpoint: next } as const);
  }, context);
};

// A member whose task ended without recording an answer, like one that faulted, failed.
export const settleRole = (runtime: Runtime, runId: string, role: Role, context: Context) =>
  runtime.commit(async (tx) => {
    const run = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, runId);

    for (const member of run?.members ?? [])
      if (member.role === role && member.state === 'running')
        Object.assign(member, {
          state: 'failed',
          error: 'It stopped before it answered.',
          endedAt: runtime.now(),
        });
  }, context);

export const answeredBy = (run: StoredCouncilRun, role: Role) =>
  run.members.filter((member) => member.role === role && member.state === 'done');
