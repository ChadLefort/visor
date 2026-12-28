import type { Context } from '@earendil-works/chord/context';
import { AssistantEntry, defineTask, ToolResultEntry, UsageDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Cursor, TaskId, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { APPLY_SLOT } from '@visor/shared/agents/council';
import type { CouncilMember, CouncilPhase, CouncilSlot } from '@visor/shared/agents/council';

import { abortTask } from '~/server/runtime/harness';
import { readTranscript } from '~/server/runtime/snapshot/snapshot';
import { agentRecord, createChild, toolsFor } from '~/server/workflow/subagents/delegation';
import type { ChildSpec } from '~/server/workflow/subagents/delegation';
import { AgentsDoc } from '~/server/workflow/subagents/documents';
import { answerText } from '~/server/workflow/subagents/ending';
import { assign, settleRecord } from '~/server/workflow/subagents/follow-up';

import { memberRule, ownWorktree, withheldTools } from './access';
import { TERMINAL, worksOnItsOwn } from './coordinator';
import type { CoordinatorInput, CoordinatorState, Runtime } from './coordinator';
import { CouncilDoc, findRun, readRun } from './documents';
import type { StoredCouncilRun, StoredMember } from './documents';
import {
  applierAssignment,
  compactDigest,
  reviewerAssignment,
  sharedTask,
  workerAssignment,
  workerPlace,
} from './prompts';
import type { WorkerOutput } from './prompts';
import { conversationSources, replacedNotes, resolveSlot } from './sources';
import type { ConversationSources, CouncilDependencies } from './sources';

export type Role = CouncilMember['role'];

const logger = getLogger(['visor', 'council']);

const logFailure = (
  run: Pick<StoredCouncilRun, 'id' | 'council'>,
  member: Pick<StoredMember, 'role' | 'number' | 'model' | 'agentName'>,
  reason: string,
) =>
  logger.warning('Council {council} {role} {number} on {model} failed: {reason}', {
    council: run.council,
    run: run.id,
    role: member.role,
    number: member.number,
    model: member.model ?? 'the conversation model',
    agent: member.agentName,
    reason,
  });

type MemberInput = { owner: ConversationId; run: string; member: number; assignment: string };

const memberStats = async (tx: Tx, child: ConversationId) => {
  let turns = 0;
  let tools = 0;
  let cursor: Cursor | undefined;

  do {
    const page = await tx.scanEntries({ conversationId: child }, 100, cursor);

    for (const entry of page.items) {
      if (AssistantEntry.is(entry)) turns++;
      else if (ToolResultEntry.is(entry)) tools++;
    }

    cursor = page.next;
  } while (cursor);

  const usage = await tx.doc(UsageDoc, child);
  const tokens = Object.values(usage.models).reduce((sum, model) => sum + model.output, 0);

  return { turns, tools, tokens };
};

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
      let failed: Parameters<typeof logFailure> | undefined;

      await runtime.commit(async (tx) => {
        const { answered, text, ending } = await answerText(tx, child, settled);
        const endedAt = runtime.now();

        await settleRecord(tx, owner, id, answered, text, endedAt);

        const found = findRun((await tx.doc(CouncilDoc, owner)).runs, run);
        const stored = found?.members[member];

        failed = undefined;

        if (found && stored?.state === 'running') {
          Object.assign(stored, await memberStats(tx, child), {
            state: answered ? 'done' : 'failed',
            endedAt,
            ...(answered ? { output: text } : { error: text.slice(0, 2000) }),
          });

          if (ending) failed = [{ id: found.id, council: found.council }, { ...stored }, ending];
        }

        return TERMINAL;
      }, context);

      if (failed) logFailure(...failed);
    },
  },
  abort: abortTask,
});

type Planned =
  { index: number; error: string } | { index: number; spec: ChildSpec; assignment: string };

type PlanInput = {
  run: StoredCouncilRun;
  sources: ConversationSources;
  task: string;
  digest: string;
  members: readonly WorkerOutput[];
};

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

  if (member.role === 'apply') {
    return applierAssignment({ task, request: run.request }, members, slot);
  }

  return reviewerAssignment(
    { mode: run.mode, task, request: run.request, ...(run.lineup.digest ? { digest } : {}) },
    members,
    slot,
  );
};

const CHILD_ROLES: Record<Role, ChildSpec['args']['role']> = {
  worker: 'investigator',
  reviewer: 'reviewer',
  apply: 'implementer',
};

const accessOf = (member: StoredMember, { run, sources }: PlanInput) => {
  const rule = memberRule(run.mode, member);
  const withheld = withheldTools(rule);
  const worktree = ownWorktree(rule);

  if (worktree) return { cwd: worktree, place: workerPlace(worktree), withheld };

  return rule
    ? { cwd: sources.agent?.cwd, readOnly: true, withheld }
    : { cwd: run.primary ?? sources.agent?.cwd, readOnly: false, withheld };
};

const planMember = async (runtime: Runtime, input: PlanInput, index: number): Promise<Planned> => {
  const { sources } = input;
  const member = input.run.members[index];

  if (!member) return { index, error: 'Its member record is missing from the run.' };

  const slot = slotOf(input.run, member);

  if (!slot) return { index, error: 'Its slot is missing from the lineup.' };

  try {
    const { definition, resolved } = await resolveSlot(runtime.models, slot, sources);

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
    return { index, error: error instanceof Error ? error.message : String(error) };
  }
};

const startMember = async (
  tx: Tx,
  runtime: Runtime,
  run: StoredCouncilRun,
  plan: Extract<Planned, { spec: ChildSpec }>,
) => {
  const owner = runtime.conversationId;
  const member = run.members[plan.index];

  if (!member) throw new Error(`Council member ${plan.index} is missing from the run.`);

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

const notesOf = ({ notes = [], members }: StoredCouncilRun, planned: readonly Planned[]) => {
  const fresh = new Map(
    planned.flatMap((plan) => {
      const slot = members[plan.index]?.slot;

      return slot ? [[slot, 'spec' in plan ? plan.spec.resolved : undefined] as const] : [];
    }),
  );

  return [
    ...notes.filter(({ slot }) => slot === undefined || !fresh.has(slot)),
    ...[...fresh].flatMap(([slot, resolved]) => replacedNotes(slot, resolved)),
  ];
};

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

  const planned = await Promise.all(
    run.members.flatMap((member, index) =>
      member.role === role && member.state === 'waiting' ? [planMember(runtime, input, index)] : [],
    ),
  );

  await runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, owner)).runs, run.id);

    if (!stored || !worksOnItsOwn(stored)) return TERMINAL;

    stored.phase = PHASES[role];

    if (sources.inVm) stored.notes = notesOf(run, planned);

    const ids: TaskId[] = [];

    for (const plan of planned) {
      if ('spec' in plan) {
        ids.push(await startMember(tx, runtime, stored, plan));
      } else {
        const member = stored.members[plan.index];

        if (member) Object.assign(member, { state: 'failed', error: plan.error });
      }
    }

    return ids.length
      ? ({ status: 'waiting', checkpoint: next, on: ids, policy: 'allSettled' } as const)
      : ({ status: 'running', checkpoint: next } as const);
  }, context);

  for (const plan of planned) {
    const member = run.members[plan.index];

    if ('error' in plan && member) logFailure(run, member, plan.error);
  }
};

const STOPPED = 'It stopped before it answered.';

export const settleRole = async (runtime: Runtime, runId: string, role: Role, context: Context) => {
  let stopped: Parameters<typeof logFailure>[] = [];

  await runtime.commit(async (tx) => {
    const run = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, runId);

    stopped = [];

    if (!run) return;

    for (const member of run.members) {
      if (member.role === role && member.state === 'running') {
        Object.assign(member, {
          state: 'failed',
          error: STOPPED,
          endedAt: runtime.now(),
        });
        stopped.push([{ id: run.id, council: run.council }, { ...member }, STOPPED]);
      }
    }
  }, context);

  for (const each of stopped) logFailure(...each);
};

export const answeredBy = (run: StoredCouncilRun, role: Role) =>
  run.members.filter((member) => member.role === role && member.state === 'done');
