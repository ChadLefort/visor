import type { Context } from '@earendil-works/chord/context';
import { defineTask } from '@earendil-works/pi-durable';
import { memberTitle } from '@visor/shared/agents/council';
import { councilWorking } from '@visor/shared/agents/council-progress';
import { hasStages } from '@visor/shared/chats/ticket';
import type { CouncilReport } from '@visor/shared/chats/transcript';

import { ItemDoc, markChanged } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import { measureWorkers, prepareWorktrees } from './changes';
import { markStopped, TERMINAL, worksOnItsOwn } from './coordinator';
import type { CoordinatorInput, CoordinatorState, Runtime } from './coordinator';
import { finish, land } from './decide';
import { COUNCIL_REPORT_ENTRY, CouncilDoc, findRun, readRun } from './documents';
import type { StoredCouncilRun } from './documents';
import { answeredBy, MemberTask, settleRole, startRole } from './members';
import type { Role } from './members';
import type { CouncilDependencies } from './sources';
import { removeReadWorktrees } from './worktrees';

const isAuto = (item: StoredItem | undefined) =>
  Boolean(item && hasStages(item) && item.mode === 'auto');

const appliesAlone = (run: StoredCouncilRun, item: StoredItem | undefined) =>
  run.mode === 'changes' && Boolean(run.lineup.apply) && isAuto(item);

type Answer = { number: number; text: string };

const answersOf = (run: StoredCouncilRun, role: Role): Answer[] =>
  answeredBy(run, role).map(({ number, output }) => ({ number, text: output ?? '' }));

const uncheckedAnswers = (run: StoredCouncilRun) =>
  run.mode === 'changes' ? [] : answersOf(run, 'worker');

const reportLead = (run: StoredCouncilRun, item: StoredItem | undefined, error?: string) => {
  const name = run.council;

  if (error) {
    const unchecked = uncheckedAnswers(run).length
      ? " The workers' answers are below, and no reviewer checked them: check what you pass on against the code yourself."
      : '';

    return `The ${name} council failed: ${error} Tell the owner what happened.${unchecked}`;
  }

  if (run.mode === 'changes') {
    return appliesAlone(run, item)
      ? `The ${name} council finished, and Visor applies the reviewers' plan now. End your turn; a message says what landed.`
      : `The ${name} council finished. Each worker's changes are in its own worktree. Show the comparison briefly, say which you'd pick, and end your turn. The report already asks the owner what to apply, so don't call \`ask\`. If they pick in words instead, call \`council\` with \`apply\`.`;
  }

  return isAuto(item)
    ? `The ${name} council finished. Address the verified findings within this stage's rules.`
    : `The ${name} council finished. Show its findings briefly and wait for the owner to say which to fix.`;
};

const failures = (run: StoredCouncilRun) =>
  run.members
    .filter(({ state }) => state === 'failed' || state === 'stopped')
    .map((member) => `- ${memberTitle(member)}: ${member.error ?? 'It failed.'}`)
    .join('\n');

const underTitles = (role: Role, answers: readonly Answer[]) =>
  answers.map(({ number, text }) => `## ${memberTitle({ role, number })}\n\n${text}`);

const reportBody = (reviews: readonly Answer[], run: StoredCouncilRun) => {
  const [first] = reviews;

  if (!first) {
    return [
      failures(run) || 'No member answered.',
      ...underTitles('worker', uncheckedAnswers(run)),
    ].join('\n\n');
  }

  return reviews.length === 1 ? first.text : underTitles('reviewer', reviews).join('\n\n');
};

const differences = (run: StoredCouncilRun) => {
  const lines = (run.notes ?? []).map(({ slot, note }) => {
    const member = run.members.find((each) => slot !== undefined && each.slot === slot);
    const title = member ? memberTitle(member) : slot && memberTitle({ role: 'apply', number: 1 });

    return `- ${title ? `${title}: ` : ''}${note}.`;
  });

  return lines.length
    ? `\n\nThis council ran in a VM, so it differed from its file:\n${lines.join('\n')}`
    : '';
};

type Outcome = { reviews: Answer[]; error?: string; auto: boolean };

const closeReview = (stored: StoredCouncilRun, { reviews, error, auto }: Outcome, now: number) => {
  stored.reviews = reviews;

  if (error) {
    stored.phase = 'failed';
    stored.error = error;

    return TERMINAL;
  }

  if (stored.mode === 'review') {
    stored.phase = 'done';

    return TERMINAL;
  }

  stored.phase = 'decide';
  stored.decideAt = now;

  if (!auto) return TERMINAL;

  stored.decision = { choice: 'plan', state: 'running' };

  return { status: 'running', checkpoint: { phase: 'land' } } as const;
};

const report = async (runtime: Runtime, runId: string, context: Context) => {
  await settleRole(runtime, runId, 'reviewer', context);

  const run = await readRun(runtime, runId, context);

  const item =
    (await runtime.snapshot(ItemDoc, runtime.conversationId, context))?.item ?? undefined;

  const reviews = answersOf(run, 'reviewer');

  const error = !answeredBy(run, 'worker').length
    ? 'Every worker failed.'
    : reviews.length
      ? undefined
      : 'Every reviewer failed.';

  const outcome = { reviews, ...(error ? { error } : {}), auto: appliesAlone(run, item) };

  if (error) await removeReadWorktrees(run);

  const parent = await runtime.conversation(runtime.conversationId, context);

  return runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, run.id);

    if (!stored || !worksOnItsOwn(stored)) return TERMINAL;

    await parent?.admit(tx, {
      type: 'input',
      content: `${reportLead(run, item, error)}\n\n${reportBody(reviews, run)}${differences(run)}`,
      whenBusy: 'followUp',
      requestId: `council-report:${run.id}`,
      entry: {
        kind: COUNCIL_REPORT_ENTRY,
        data: { run: run.id, name: run.council } satisfies CouncilReport,
      },
    });
    await markChanged(tx, runtime.conversationId);

    return closeReview(stored, outcome, runtime.now());
  }, context);
};

const stopRun = async (
  task: { input: CoordinatorInput },
  runtime: Pick<Runtime, 'commit' | 'conversationId' | 'now' | 'snapshot' | 'snapshotAsOf'>,
  context: Context,
) => {
  const run = await readRun(runtime, task.input.run, context).catch(() => undefined);

  if (run) await removeReadWorktrees(run);

  return runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, task.input.run);

    if (stored && councilWorking(stored)) markStopped(stored, runtime.now());

    return { status: 'terminal', outcome: { status: 'aborted' } } as const;
  }, context);
};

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
