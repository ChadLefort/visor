import { InboxDoc } from '@earendil-works/pi-durable';
import type { ConversationId, TaskId, TaskRuntime, Tx } from '@earendil-works/pi-durable';
import { CouncilSchema } from '@visor/shared/agents/council';
import type { Council, CouncilRun } from '@visor/shared/agents/council';

import { durableId } from '~/server/runtime/durable-ids';

import { COUNCIL_REPORT_ENTRY, CouncilDoc } from './documents';
import type { StoredCouncilRun, StoredProposal } from './documents';

export type CoordinatorInput = { run: string; decide?: boolean };

export type CoordinatorState =
  | { phase: 'workers' }
  | { phase: 'reviewers' }
  | { phase: 'report' }
  | { phase: 'land' }
  | { phase: 'finish' };

export type Runtime = TaskRuntime<CoordinatorInput, CoordinatorState, null, object>;

export const TERMINAL = {
  status: 'terminal',
  outcome: { status: 'completed', result: null },
} as const;

export const coordinatorRef: (task: TaskId) => string = String;

export const coordinatorTask = (run: Pick<StoredCouncilRun, 'coordinator'>) =>
  run.coordinator === undefined ? undefined : durableId<TaskId>(Number(run.coordinator));

const WORKING: ReadonlySet<CouncilRun['phase']> = new Set(['workers', 'reviewers', 'apply']);

export const isWorking = (run: Pick<CouncilRun, 'phase'>) => WORKING.has(run.phase);

export const isUnfinished = (run: Pick<CouncilRun, 'phase'>) =>
  isWorking(run) || run.phase === 'decide';

const LIVE_TASK = new Set(['pending', 'running', 'waiting', 'sleeping', 'completing']);

export const coordinatorAlive = async (tx: Tx, run: Pick<StoredCouncilRun, 'coordinator'>) => {
  const task = coordinatorTask(run);
  const found = task === undefined ? undefined : await tx.task(task);

  return Boolean(found && LIVE_TASK.has(found.state.status));
};

/**
 * Whether a run still works: its record says so and its coordinator is alive. A coordinator that
 * faulted leaves its record behind, which then holds nothing up.
 */
const runWorking = async (tx: Tx, run: Pick<StoredCouncilRun, 'phase' | 'coordinator'>) =>
  isWorking(run) && (await coordinatorAlive(tx, run));

const awaitsCoordinator = (run: StoredCouncilRun) =>
  isWorking(run) || (run.phase === 'decide' && run.decision?.state === 'running');

export const councilTasks = async (tx: Tx, id: ConversationId) => {
  const tasks: TaskId[] = [];

  for (const run of (await tx.doc(CouncilDoc, id)).runs) {
    const task = coordinatorTask(run);

    if (task !== undefined && awaitsCoordinator(run) && (await coordinatorAlive(tx, run))) {
      tasks.push(task);
    }
  }

  return tasks;
};

export const workingCouncil = async (tx: Tx, id: ConversationId) => {
  for (const run of (await tx.doc(CouncilDoc, id)).runs) {
    if (run.phase === 'decide' || (await runWorking(tx, run))) {
      return run;
    }
  }

  return undefined;
};

export const markStopped = (run: Pick<CouncilRun, 'phase' | 'members'>, now: number) => {
  run.phase = 'stopped';

  for (const member of run.members) {
    if (member.state === 'running') {
      member.endedAt = now;
    }

    if (member.state === 'running' || member.state === 'waiting') {
      member.state = 'stopped';
    }
  }
};

const queuedReport = async (tx: Tx, id: ConversationId) =>
  (await tx.doc(InboxDoc, id)).items.find((item) => item.entry?.kind === COUNCIL_REPORT_ENTRY);

const LANDING = 'End your turn; a message says what landed.';

const waitFor = ({ council, phase }: Pick<CouncilRun, 'council' | 'phase'>) => {
  if (phase === 'decide') {
    return `The ${council} council's changes wait for the owner to pick what to apply. ${LANDING}`;
  }

  return phase === 'apply'
    ? `The ${council} council is applying its changes. ${LANDING}`
    : `The ${council} council is still working. End your turn; its report arrives as a message.`;
};

export const councilWait = async (tx: Tx, id: ConversationId) => {
  const working = await workingCouncil(tx, id);

  if (working) {
    return waitFor(working);
  }

  const { proposal } = await tx.doc(CouncilDoc, id);

  if (proposal?.stage) {
    return `The ${proposal.council} council's card waits for the owner to start or dismiss it. End your turn; its report arrives as a message.`;
  }

  return (await queuedReport(tx, id))
    ? "A council's report is waiting for you. End your turn to read it first."
    : undefined;
};

export const orphanedRuns = async (tx: Tx, runs: readonly StoredCouncilRun[]) => {
  const orphaned = new Set<string>();

  for (const run of runs) {
    if (awaitsCoordinator(run) && !(await coordinatorAlive(tx, run))) {
      orphaned.add(run.id);
    }
  }

  return orphaned;
};

/**
 * A plain copy of the councils for the owner, without what only the server reads. The schema
 * drops the server's fields and copies the rest, out of the commit it was read in.
 */
const publicCouncil = (council: {
  proposal?: StoredProposal;
  runs: readonly StoredCouncilRun[];
}): Council =>
  CouncilSchema.parse({
    ...(council.proposal ? { proposal: council.proposal } : {}),
    runs: council.runs,
  });

const APPLY_STOPPED = 'Applying stopped before it finished. Pick again.';

/**
 * The councils as the owner sees them, given the runs whose coordinator ended without closing
 * them: such a run shows as failed rather than working for ever, and such a pick shows as failed,
 * for the owner to pick again.
 */
export const readPublicCouncil = (
  stored: Parameters<typeof publicCouncil>[0],
  orphaned: ReadonlySet<string>,
  now: number,
): Council => {
  const council = publicCouncil(stored);

  for (const run of council.runs) {
    if (!orphaned.has(run.id)) {
      continue;
    }

    if (isWorking(run)) {
      markStopped(run, now);
      run.phase = 'failed';
      run.error ??= 'The council stopped before it finished.';
    } else if (run.phase === 'decide' && run.decision?.state === 'running') {
      Object.assign(run.decision, { state: 'failed', error: APPLY_STOPPED });
    }
  }

  return council;
};
