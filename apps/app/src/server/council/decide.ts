import type { Context } from '@earendil-works/chord/context';
import type { Task, Tx } from '@earendil-works/pi-durable';
import { APPLY_SLOT } from '@visor/shared/agents/council';
import type { ApplyCouncil } from '@visor/shared/agents/council';
import { RequestError } from '@visor/shared/responses';

import { startBackgroundTask } from '~/server/runtime/harness';
import { markChanged, requireItem } from '~/server/workflow/documents';
import { readWords } from '~/server/workflow/owners-word';
import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

import { coordinatorAlive, coordinatorRef, TERMINAL } from './coordinator';
import type { CoordinatorInput, Runtime } from './coordinator';
import { CouncilDoc, findRun, readRun } from './documents';
import type { StoredCouncilRun } from './documents';
import { settleRole, startRole } from './members';
import type { CouncilDependencies } from './sources';
import { readCouncil } from './view';
import { applyPatch, removeRunWorktrees } from './worktrees';

const FINISHING = { status: 'running', checkpoint: { phase: 'finish' } } as const;

type ChangeRun = (run: StoredCouncilRun) => void;

const changeRun = async (tx: Tx, runtime: Runtime, runId: string, change: ChangeRun) => {
  const run = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, runId);

  if (run) change(run);

  await markChanged(tx, runtime.conversationId);
};

const settleDecision = async (
  runtime: Runtime,
  run: StoredCouncilRun,
  { content, requestId }: { content: string; requestId: string },
  change: ChangeRun,
  context: Context,
) => {
  const parent = await runtime.conversation(runtime.conversationId, context);

  return runtime.commit(async (tx) => {
    await parent?.admit(tx, {
      type: 'input',
      content,
      whenBusy: 'followUp',
      requestId,
      entry: { kind: AGENT_REPORT_ENTRY, data: { name: `Council: ${run.council}` } },
    });
    await changeRun(tx, runtime, run.id, change);

    return TERMINAL;
  }, context);
};

// The pick didn't land: the run waits in `decide` again, saying why, for the owner to pick again.
const failDecision = async (
  runtime: Runtime,
  run: StoredCouncilRun,
  error: string,
  context: Context,
) =>
  settleDecision(
    runtime,
    run,
    {
      content: `The owner's pick from the ${run.council} council didn't land. Tell them why and end your turn: they pick again, on the council's card or in words.\n\n${error}`,
      requestId: `council-not-landed:${run.id}:${run.coordinator}`,
    },
    (stored) => {
      stored.phase = 'decide';
      stored.decideAt = runtime.now();

      if (stored.decision) Object.assign(stored.decision, { state: 'failed', error });
    },
    context,
  );

const landedText = (run: StoredCouncilRun, answer?: string) => {
  const { decision, council } = run;
  const lead = 'Carry on with the stage; the changes are uncommitted in your worktree.';

  if (decision?.choice === 'plan') {
    return `The ${council} council's plan is applied. ${lead}\n\n${answer ?? 'Apply finished.'}`;
  }

  return decision?.choice === 'worker'
    ? `Worker ${decision.worker}'s changes from the ${council} council are applied. ${lead}\n\nApplied worker ${decision.worker}'s changes as they were.`
    : `The owner applied none of the ${council} council's changes. Carry on.\n\nNothing was applied.`;
};

export const finish = async (runtime: Runtime, runId: string, context: Context) => {
  await settleRole(runtime, runId, 'apply', context);

  const run = await readRun(runtime, runId, context);
  const apply = run.members.find((member) => member.role === 'apply');

  if (run.decision?.choice === 'plan' && apply?.state !== 'done') {
    return failDecision(
      runtime,
      run,
      `The Apply agent didn't finish: ${apply?.error ?? 'it stopped.'}`,
      context,
    );
  }

  // Gone before the run says done, so nothing finds a finished run's worktrees still there.
  await removeRunWorktrees(run);

  return settleDecision(
    runtime,
    run,
    { content: landedText(run, apply?.output), requestId: `council-landed:${run.id}` },
    (stored) => {
      stored.phase = 'done';

      if (stored.decision) Object.assign(stored.decision, { state: 'done' });
    },
    context,
  );
};

const startApply = async (
  dependencies: CouncilDependencies,
  runtime: Runtime,
  runId: string,
  context: Context,
) => {
  await runtime.commit(async (tx) => {
    await changeRun(tx, runtime, runId, (run) => {
      run.phase = 'apply';
      run.members = run.members.filter((member) => member.role !== 'apply');
      run.members.push({ role: 'apply', number: 1, slot: APPLY_SLOT, state: 'waiting' });
    });

    return undefined;
  }, context);

  return startRole(dependencies, runtime, { run: runId }, 'apply', { phase: 'finish' }, context);
};

export const land = async (
  dependencies: CouncilDependencies,
  runtime: Runtime,
  runId: string,
  context: Context,
) => {
  const run = await readRun(runtime, runId, context);
  const { decision, primary } = run;

  if (!decision || !primary) return runtime.commit(async () => TERMINAL, context);

  if (decision.choice === 'plan') return startApply(dependencies, runtime, runId, context);

  if (decision.choice === 'worker') {
    const patch = run.members.find(
      (member) => member.role === 'worker' && member.number === decision.worker,
    )?.patch;

    const error = patch ? await applyPatch(primary, patch) : 'its changes were not saved';

    if (error) {
      return failDecision(
        runtime,
        run,
        `Worker ${decision.worker}'s changes don't apply cleanly here: ${error.replace(/\.$/, '')}.`,
        context,
      );
    }
  }

  // Landed: the rest runs from `finish`, so a restart never applies the changes a second time.
  return runtime.commit(async () => FINISHING, context);
};

const refused = (message: string) => new RequestError('invalid-request', message);

// A pick lands only on a run that waits for one, and only a worker that changed something.
const pickedRun = (run: StoredCouncilRun | undefined, pick: ApplyCouncil) => {
  if (!run) throw refused('That council run is not part of this conversation.');

  if (run.phase !== 'decide') throw refused("That council isn't waiting for a pick.");

  const worker = run.members.find(
    (member) => member.role === 'worker' && member.number === pick.worker,
  );

  if (pick.choice === 'worker' && !worker?.diff?.files) {
    throw refused(`Worker ${pick.worker} has no changes to apply.`);
  }

  return run;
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
  inWords = false,
) => {
  const conversation = await dependencies.engine().conversationFor(key);

  await conversation.commit(async (tx) => {
    const run = findRun((await tx.doc(CouncilDoc, conversation.id)).runs, runId);

    if (run?.decision?.state === 'running' && (await coordinatorAlive(tx, run))) return;

    const picked = pickedRun(run, pick);
    const words = await readWords(tx, await requireItem(tx, conversation.id));

    if (inWords && !(words.owner && words.owner.at > (picked.decideAt ?? 0))) {
      throw refused(
        "Only the owner picks what lands, and they haven't written since the council finished or its last pick. End your turn and wait for their pick.",
      );
    }

    picked.decision = { ...pick, state: 'running' };
    picked.coordinator = coordinatorRef(
      await startBackgroundTask(tx, coordinator, { run: picked.id, decide: true }),
    );

    if (pick.choice !== 'none') words.spend();

    await markChanged(tx, conversation.id);
  }, dependencies.context);

  return readCouncil(dependencies, conversation.id);
};
