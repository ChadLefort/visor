import type { Context } from '@earendil-works/chord/context';
import { defineTask } from '@earendil-works/pi-durable';
import { memberTitle } from '@visor/shared/council';
import { type CouncilReport, hasStages } from '@visor/shared/types';

import { ItemDoc, type StoredItem } from '@/server/workflow/documents';

import { measureWorkers, prepareWorktrees } from './changes';
import { finish, land } from './decide';
import {
  COUNCIL_REPORT_ENTRY,
  CouncilDoc,
  findRun,
  isWorking,
  markStopped,
  readRun,
  type StoredCouncilRun,
} from './documents';
import {
  answeredBy,
  type CoordinatorState,
  MemberTask,
  type Runtime,
  settleRole,
  startRole,
} from './members';
import type { CoordinatorInput } from './proposal';
import type { CouncilDependencies } from './sources';
import { removeRunWorktrees } from './worktrees';

const isAuto = (item: StoredItem | undefined) =>
  Boolean(item && hasStages(item) && item.mode === 'auto');

// In Auto, a lineup with an Apply agent carries out the reviewers' plan without waiting.
const appliesAlone = (run: StoredCouncilRun, item: StoredItem | undefined) =>
  run.mode === 'changes' && Boolean(run.lineup.apply) && isAuto(item);

// The first paragraph is for the model; the transcript shows what follows it.
const reportLead = (run: StoredCouncilRun, item: StoredItem | undefined, error?: string) => {
  const name = run.council;

  if (error) return `The ${name} council failed: ${error} Tell the owner what happened.`;

  if (run.mode === 'changes')
    return appliesAlone(run, item)
      ? `The ${name} council finished, and Visor applies the reviewers' plan now. End your turn; a message says what landed.`
      : `The ${name} council finished. Each worker's changes are in its own worktree. Show the comparison briefly and wait for the owner to pick what to apply.`;

  return isAuto(item)
    ? `The ${name} council finished. Address the verified findings within this stage's rules.`
    : `The ${name} council finished. Show its findings briefly and wait for the owner to say which to fix.`;
};

const failures = (run: StoredCouncilRun) =>
  run.members
    .filter((member) => member.state === 'failed')
    .map((member) => `- ${memberTitle(member)}: ${member.error ?? 'It failed.'}`)
    .join('\n');

const reportBody = (
  reviews: readonly { number: number; text: string }[],
  run: StoredCouncilRun,
) => {
  if (!reviews.length) return failures(run) || 'No member answered.';

  return reviews.length === 1
    ? reviews[0]!.text
    : reviews
        .map(
          (review) =>
            `## ${memberTitle({ role: 'reviewer', number: review.number })}\n\n${review.text}`,
        )
        .join('\n\n');
};

type Outcome = { reviews: { number: number; text: string }[]; error?: string; auto: boolean };

const TERMINAL = { status: 'terminal', outcome: { status: 'completed', result: null } } as const;

// Closes the reviewers' part of a run: done or failed, or for one that makes changes, waiting on
// the owner's pick, or in Auto going on with the reviewers' plan.
const closeReview = (stored: StoredCouncilRun, { reviews, error, auto }: Outcome) => {
  stored.reviews = reviews;

  if (error) {
    stored.phase = 'failed';
    stored.error = error;

    return TERMINAL;
  }

  stored.phase = stored.mode === 'changes' ? 'decide' : 'done';

  if (!auto) return TERMINAL;

  stored.decision = { choice: 'plan', state: 'running' };

  return { status: 'running', checkpoint: { phase: 'land' } } as const;
};

// Posts the report and closes the reviewers' part of the run.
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
      entry: {
        kind: COUNCIL_REPORT_ENTRY,
        data: { run: run.id, name: run.council } satisfies CouncilReport,
      },
    },
    context,
  );

  const outcome = { reviews, ...(error ? { error } : {}), auto: appliesAlone(run, item) };

  if (error) await removeRunWorktrees(run);

  return runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, run.id);

    return stored && isWorking(stored) ? closeReview(stored, outcome) : TERMINAL;
  }, context);
};

// Stopped by the owner or the conversation's Stop: its members went first, and the run says so,
// and its workers' worktrees go.
const stopRun = async (
  task: { input: CoordinatorInput },
  runtime: Pick<Runtime, 'commit' | 'conversationId' | 'now' | 'snapshot' | 'snapshotAsOf'>,
  context: Context,
) => {
  const run = await readRun(runtime, task.input.run, context).catch(() => undefined);

  if (run) await removeRunWorktrees(run);

  return runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, task.input.run);

    if (stored && (isWorking(stored) || stored.phase === 'decide'))
      markStopped(stored, runtime.now());

    return { status: 'terminal', outcome: { status: 'aborted' } } as const;
  }, context);
};

/**
 * A council's run: its workers, then once every one settles its reviewers, then its report. One
 * that makes changes then lands what the owner picks, in a task of its own that starts at `land`.
 * Each phase starts its members and waits on them without running. Stopping it stops every member.
 */
export const createCouncilTasks = (dependencies: CouncilDependencies) => {
  const coordinator = defineTask<CoordinatorInput, CoordinatorState, null>({
    name: 'durable.council',
    version: 1,
    initial: (input) => (input.decide ? { phase: 'land' } : { phase: 'workers' }),
    phases: {
      workers: async (task, runtime, context) => {
        await prepareWorktrees(dependencies, runtime, task.input.run, context);

        return startRole(
          dependencies,
          runtime,
          task.input,
          'worker',
          { phase: 'reviewers' },
          context,
        );
      },
      reviewers: async (task, runtime, context) => {
        await settleRole(runtime, task.input.run, 'worker', context);
        await measureWorkers(runtime, task.input.run, context);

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
      land: (task, runtime, context) => land(dependencies, runtime, task.input.run, context),
      finish: (task, runtime, context) => finish(runtime, task.input.run, context),
    },
    abort: stopRun,
  });

  return { coordinator, tasks: [coordinator, MemberTask] };
};
