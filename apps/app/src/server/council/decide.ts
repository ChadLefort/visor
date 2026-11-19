// What lands once a council that makes changes finishes: the reviewers' plan, carried out by an
// Apply agent, one worker's changes as they are, or nothing.
import type { Context } from '@earendil-works/chord/context';
import type { Task } from '@earendil-works/pi-durable';
import { APPLY_SLOT, type ApplyCouncil } from '@visor/shared/council';
import { WorkflowControlError } from '@visor/shared/responses';

import { startBackgroundTask } from '@/server/runtime/harness';
import { AGENT_REPORT_ENTRY } from '@/server/workflow/subagents/documents';

import {
  CouncilDoc,
  findRun,
  readPublicCouncil,
  readRun,
  type StoredCouncilRun,
  taskAlive,
} from './documents';
import { type Runtime, settleRole, startRole } from './members';
import type { CoordinatorInput } from './proposal';
import type { CouncilDependencies } from './sources';
import { applyPatch, removeRunWorktrees } from './worktrees';

const TERMINAL = { status: 'terminal', outcome: { status: 'completed', result: null } } as const;

const FINISHING = { status: 'running', checkpoint: { phase: 'finish' } } as const;

// Changes the run, and with `end`, ends the task in the same commit.
const commitRun = (
  runtime: Runtime,
  runId: string,
  change: (run: StoredCouncilRun) => void,
  context: Context,
  end = true,
) =>
  runtime.commit(async (tx) => {
    const run = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, runId);

    if (run) change(run);

    return end ? TERMINAL : undefined;
  }, context);

// The pick didn't land: the run waits in `decide` again, saying why, for the owner to pick again.
const failDecision = (runtime: Runtime, runId: string, error: string, context: Context) =>
  commitRun(
    runtime,
    runId,
    (run) => {
      run.phase = 'decide';

      if (run.decision) Object.assign(run.decision, { state: 'failed', error });
    },
    context,
  );

const landedText = (run: StoredCouncilRun, answer?: string) => {
  const { decision, council } = run;
  const lead = 'Carry on with the stage; the changes are uncommitted in your worktree.';

  if (decision?.choice === 'plan')
    return `The ${council} council's plan is applied. ${lead}\n\n${answer ?? 'Apply finished.'}`;

  return decision?.choice === 'worker'
    ? `Worker ${decision.worker}'s changes from the ${council} council are applied. ${lead}\n\nApplied worker ${decision.worker}'s changes as they were.`
    : `The owner applied none of the ${council} council's changes. Carry on.\n\nNothing was applied.`;
};

/**
 * Closes a run once its pick landed: done, a message to the conversation saying what landed, and
 * its workers' worktrees gone. Apply that ended without an answer sends the run back to `decide`.
 */
export const finish = async (runtime: Runtime, runId: string, context: Context) => {
  await settleRole(runtime, runId, 'apply', context);

  const run = await readRun(runtime, runId, context);
  const apply = run.members.find((member) => member.role === 'apply');

  if (run.decision?.choice === 'plan' && apply?.state !== 'done')
    return failDecision(
      runtime,
      runId,
      `The Apply agent didn't finish: ${apply?.error ?? 'it stopped.'}`,
      context,
    );

  const parent = await runtime.conversation(runtime.conversationId, context);

  await parent?.submit(
    {
      type: 'input',
      content: landedText(run, apply?.output),
      whenBusy: 'followUp',
      requestId: `council-landed:${run.id}`,
      entry: { kind: AGENT_REPORT_ENTRY, data: { name: `Council: ${run.council}` } },
    },
    context,
  );

  // Gone before the run says done, so nothing finds a finished run's worktrees still there.
  await removeRunWorktrees(run);
  await commitRun(
    runtime,
    runId,
    (stored) => {
      stored.phase = 'done';

      if (stored.decision) Object.assign(stored.decision, { state: 'done' });
    },
    context,
  );
};

// Apply works in the primary's worktree on the reviewers' plan; an earlier one that failed goes.
const startApply = async (
  dependencies: CouncilDependencies,
  runtime: Runtime,
  runId: string,
  context: Context,
) => {
  await commitRun(
    runtime,
    runId,
    (run) => {
      run.phase = 'apply';
      run.members = run.members.filter((member) => member.role !== 'apply');
      run.members.push({ role: 'apply', number: 1, slot: APPLY_SLOT, state: 'waiting' });
    },
    context,
    false,
  );

  return startRole(dependencies, runtime, { run: runId }, 'apply', { phase: 'finish' }, context);
};

/** Lands what the run's decision names, then goes on to `finish`. */
export const land = async (
  dependencies: CouncilDependencies,
  runtime: Runtime,
  runId: string,
  context: Context,
) => {
  const run = await readRun(runtime, runId, context);
  const { decision, primary } = run;

  if (!decision || !primary) return commitRun(runtime, runId, () => undefined, context);

  if (decision.choice === 'plan') return startApply(dependencies, runtime, runId, context);

  if (decision.choice === 'worker') {
    const patch = run.members.find(
      (member) => member.role === 'worker' && member.number === decision.worker,
    )?.patch;

    const error = patch ? await applyPatch(primary, patch) : 'its changes were not saved';

    if (error)
      return failDecision(
        runtime,
        runId,
        `Worker ${decision.worker}'s changes don't apply cleanly here: ${error.replace(/\.$/, '')}.`,
        context,
      );
  }

  // Landed: the rest runs from `finish`, so a restart never applies the changes a second time.
  return runtime.commit(async () => FINISHING, context);
};

const refused = (message: string) => new WorkflowControlError('invalid-request', message);

// A pick lands only on a run that waits for one, and only a worker that changed something.
const refusePick = (run: StoredCouncilRun | undefined, pick: ApplyCouncil) => {
  if (!run) return refused('That council run is not part of this conversation.');

  if (run.phase !== 'decide') return refused("That council isn't waiting for a pick.");

  const worker = run.members.find(
    (member) => member.role === 'worker' && member.number === pick.worker,
  );

  return pick.choice === 'worker' && !worker?.diff?.files
    ? refused(`Worker ${pick.worker} has no changes to apply.`)
    : undefined;
};

/**
 * Lands the owner's pick on a run that waits in `decide`: records it and starts the task that
 * carries it out, in one commit. A second press while that task works starts nothing.
 */
export const applyCouncil = async <S extends { phase: string }, R, H extends object>(
  dependencies: CouncilDependencies,
  coordinator: Task<CoordinatorInput, S, R, H>,
  key: string,
  runId: string,
  pick: ApplyCouncil,
) => {
  const conversation = await dependencies.engine().conversationFor(key);

  await conversation.commit(async (tx) => {
    const run = findRun((await tx.doc(CouncilDoc, conversation.id)).runs, runId);

    if (run?.decision?.state === 'running' && (await taskAlive(tx, run.coordinator))) return;

    const refusal = refusePick(run, pick);

    if (refusal || !run) throw refusal;

    run.decision = { ...pick, state: 'running' };
    run.coordinator = String(
      await startBackgroundTask(tx, coordinator, { run: run.id, decide: true }),
    );
  }, dependencies.context);

  return dependencies
    .harness()
    .commit((tx) => readPublicCouncil(tx, conversation.id), dependencies.context);
};
