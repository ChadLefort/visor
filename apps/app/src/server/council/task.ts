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
import { hasStages } from '@visor/shared/types';

import { abortTask } from '@/server/runtime/harness';
import { readTranscript } from '@/server/runtime/snapshot/snapshot';
import { ItemDoc, type StoredItem } from '@/server/workflow/documents';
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
  COUNCIL_REPORT_ENTRY,
  CouncilDoc,
  isWorking,
  markStopped,
  type StoredCouncilRun,
} from './documents';
import { compactDigest, reviewerAssignment, sharedTask, workerAssignment } from './prompts';
import type { CoordinatorInput } from './proposal';
import {
  type ConversationSources,
  conversationSources,
  type CouncilDependencies,
  resolveSlot,
} from './sources';

type Role = 'worker' | 'reviewer';

/** Members only read in a review council, whatever the stage allows. */
const WRITING_TOOLS = ['edit', 'write'];

const findRun = (runs: readonly StoredCouncilRun[], id: string) =>
  runs.find((run) => run.id === id);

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
const MemberTask = defineTask<MemberInput, { phase: 'work' }, null>({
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

type CoordinatorState = { phase: 'workers' } | { phase: 'reviewers' } | { phase: 'report' };

type Runtime = TaskRuntime<CoordinatorInput, CoordinatorState, null, object>;

type Planned =
  { index: number; error: string } | { index: number; spec: ChildSpec; assignment: string };

type PlanInput = {
  run: StoredCouncilRun;
  sources: ConversationSources;
  task: string;
  digest: string;
};

// What a member starts with: its definition, model, tools and assignment, or why it can't start.
const planMember = async (
  runtime: Runtime,
  { run, sources, task, digest }: PlanInput,
  index: number,
): Promise<Planned> => {
  const member = run.members[index]!;
  const lineup = run.lineup;
  const slot = [...lineup.workers, ...lineup.reviewers].find((each) => each.id === member.slot);

  if (!slot) return { index, error: 'Its slot is missing from the lineup.' };

  try {
    const { definition, resolved } = await resolveSlot(
      runtime.models,
      slot,
      sources.agents,
      sources.agent,
    );

    const workers = run.members.filter((each) => each.role === 'worker');

    const assignment =
      member.role === 'worker'
        ? workerAssignment(task, slot, run.request, digest)
        : reviewerAssignment(
            { task, request: run.request, ...(lineup.digest ? { digest } : {}) },
            workers,
            slot,
          );

    const spec: ChildSpec = {
      args: { role: member.role === 'worker' ? 'investigator' : 'reviewer', assignment },
      owner: runtime.conversationId,
      item: sources.item,
      definition,
      resolved,
      cwd: sources.agent?.cwd,
      tools: toolsFor(runtime, sources.agent?.tools, definition, WRITING_TOOLS),
      readOnly: true,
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

const readRun = async (runtime: Runtime, runId: string, context: Context) => {
  const doc = await runtime.snapshot(CouncilDoc, runtime.conversationId, context);
  const run = doc && findRun(doc.runs, runId);

  if (!run) throw new Error('The council run is missing.');

  return structuredClone(run);
};

/**
 * Starts the members of one role, all at once, and waits for every one to settle before the next
 * phase. One that can't start fails on its own; the rest still start.
 */
const startRole = async (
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
  };

  const planned = await Promise.all(
    run.members.flatMap((member, index) =>
      member.role === role ? [planMember(runtime, input, index)] : [],
    ),
  );

  await runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, owner)).runs, run.id);

    if (!stored || !isWorking(stored))
      return { status: 'terminal', outcome: { status: 'completed', result: null } } as const;

    stored.phase = role === 'worker' ? 'workers' : 'reviewers';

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
const settleRole = (runtime: Runtime, runId: string, role: Role, context: Context) =>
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

const answeredBy = (run: StoredCouncilRun, role: Role) =>
  run.members.filter((member) => member.role === role && member.state === 'done');

// The first paragraph is for the model; the transcript shows what follows it.
const reportLead = (run: StoredCouncilRun, item: StoredItem | undefined, error?: string) => {
  if (error) return `The ${run.council} council failed: ${error} Tell the owner what happened.`;

  return item && hasStages(item) && item.mode === 'auto'
    ? `The ${run.council} council finished. Address the verified findings within this stage's rules.`
    : `The ${run.council} council finished. Show its findings briefly and wait for the owner to say which to fix.`;
};

const failures = (run: StoredCouncilRun) =>
  run.members
    .filter((member) => member.state === 'failed')
    .map(
      (member) =>
        `- ${member.role === 'worker' ? 'Worker' : 'Reviewer'} ${member.number}: ${member.error ?? 'It failed.'}`,
    )
    .join('\n');

const reportBody = (
  reviews: readonly { number: number; text: string }[],
  run: StoredCouncilRun,
) => {
  if (!reviews.length) return failures(run) || 'No member answered.';

  return reviews.length === 1
    ? reviews[0]!.text
    : reviews.map((review) => `## Reviewer ${review.number}\n\n${review.text}`).join('\n\n');
};

// Posts the report and closes the run: done with each reviewer's answer, or failed.
const report = async (runtime: Runtime, runId: string, context: Context) => {
  await settleRole(runtime, runId, 'reviewer', context);

  const run = await readRun(runtime, runId, context);

  const item =
    (await runtime.snapshot(ItemDoc, runtime.conversationId, context))?.item ?? undefined;

  const reviews = answeredBy(run, 'reviewer').map(({ number, output }) => ({
    number,
    text: output ?? '',
  }));

  const error = !answeredBy(run, 'worker').length
    ? 'Every worker failed.'
    : reviews.length
      ? undefined
      : 'Every reviewer failed.';

  const parent = await runtime.conversation(runtime.conversationId, context);

  await parent?.submit(
    {
      type: 'input',
      content: `${reportLead(run, item, error)}\n\n${reportBody(reviews, run)}`,
      whenBusy: 'followUp',
      requestId: `council-report:${run.id}`,
      entry: { kind: COUNCIL_REPORT_ENTRY, data: { run: run.id, name: run.council } },
    },
    context,
  );

  await runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, run.id);

    if (stored && isWorking(stored)) {
      stored.phase = error ? 'failed' : 'done';
      stored.reviews = reviews;

      if (error) stored.error = error;
    }

    return { status: 'terminal', outcome: { status: 'completed', result: null } } as const;
  }, context);
};

// Stopped by the owner or the conversation's Stop: its members went first, and the run says so.
const stopRun = (
  task: { input: CoordinatorInput },
  runtime: Pick<Runtime, 'commit' | 'conversationId' | 'now'>,
  context: Context,
) =>
  runtime.commit(async (tx) => {
    const run = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, task.input.run);

    if (run && isWorking(run)) markStopped(run, runtime.now());

    return { status: 'terminal', outcome: { status: 'aborted' } } as const;
  }, context);

/**
 * A council's run: its workers, then once every one settles its reviewers, then its report. Each
 * phase starts its members and waits on them without running. Stopping it stops every member.
 */
export const createCouncilTasks = (dependencies: CouncilDependencies) => {
  const coordinator = defineTask<CoordinatorInput, CoordinatorState, null>({
    name: 'durable.council',
    version: 1,
    initial: () => ({ phase: 'workers' }),
    phases: {
      workers: (task, runtime, context) =>
        startRole(dependencies, runtime, task.input, 'worker', { phase: 'reviewers' }, context),
      reviewers: async (task, runtime, context) => {
        await settleRole(runtime, task.input.run, 'worker', context);

        const run = await readRun(runtime, task.input.run, context);

        // Reviewers weigh what the workers returned; with nothing returned, the council fails.
        if (!answeredBy(run, 'worker').length) return report(runtime, task.input.run, context);

        return startRole(
          dependencies,
          runtime,
          task.input,
          'reviewer',
          { phase: 'report' },
          context,
        );
      },
      report: (task, runtime, context) => report(runtime, task.input.run, context),
    },
    abort: stopRun,
  });

  return { coordinator, tasks: [coordinator, MemberTask] };
};
