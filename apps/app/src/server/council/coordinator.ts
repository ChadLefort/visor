// Where a council run stands: its phase on the run's record, and the coordinator task carrying it
// out, whose end the record alone can't show. Every module that asks whether a run still works
// or holds its stage asks here.
import {
  type ConversationId,
  InboxDoc,
  type TaskId,
  type TaskRuntime,
  type Tx,
} from '@earendil-works/pi-durable';
import { type Council, type CouncilRun, CouncilSchema } from '@visor/shared/council';

import {
  COUNCIL_REPORT_ENTRY,
  CouncilDoc,
  type StoredCouncilRun,
  type StoredProposal,
} from './documents';

/**
 * What a coordinator task starts with: the run it carries out, and with `decide`, only landing
 * the pick recorded on it.
 */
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

/** The task id a run keeps for its coordinator. */
export const coordinatorRef = (task: TaskId) => String(task);

export const coordinatorTask = (run: Pick<StoredCouncilRun, 'coordinator'>) =>
  run.coordinator === undefined ? undefined : (Number(run.coordinator) as TaskId);

const WORKING: readonly CouncilRun['phase'][] = ['workers', 'reviewers', 'apply'];

/** Whether a run's record says it works; its coordinator's task has the last word. */
export const isWorking = (run: Pick<CouncilRun, 'phase'>) => WORKING.includes(run.phase);

/** Whether a run works or waits on the owner's pick, which Stop ends either way. */
export const isUnfinished = (run: Pick<CouncilRun, 'phase'>) =>
  isWorking(run) || run.phase === 'decide';

const LIVE_TASK = ['pending', 'running', 'waiting', 'sleeping', 'completing'];

/** Whether the task carrying a run out is still alive. */
export const coordinatorAlive = async (tx: Tx, run: Pick<StoredCouncilRun, 'coordinator'>) => {
  const task = coordinatorTask(run);
  const found = task === undefined ? undefined : await tx.task(task);

  return Boolean(found && LIVE_TASK.includes(found.state.status));
};

/**
 * Whether a run still works: its record says so and its coordinator is alive. A coordinator that
 * faulted leaves its record behind, which then holds nothing up.
 */
const runWorking = async (tx: Tx, run: Pick<StoredCouncilRun, 'phase' | 'coordinator'>) =>
  isWorking(run) && (await coordinatorAlive(tx, run));

/**
 * The conversation's council run that still works, or whose changes wait for the owner's pick, if
 * one does.
 */
export const workingCouncil = async (tx: Tx, id: ConversationId) => {
  for (const run of (await tx.doc(CouncilDoc, id)).runs)
    if (run.phase === 'decide' || (await runWorking(tx, run))) return run;

  return undefined;
};

/** Marks a run that no longer works stopped, with each member that hadn't settled. */
export const markStopped = (run: Pick<CouncilRun, 'phase' | 'members'>, now: number) => {
  run.phase = 'stopped';

  for (const member of run.members) {
    if (member.state === 'running') member.endedAt = now;

    if (member.state === 'running' || member.state === 'waiting') member.state = 'stopped';
  }
};

// A council's report queued behind the turn that works now, which it hasn't read yet.
const queuedReport = async (tx: Tx, id: ConversationId) =>
  (await tx.doc(InboxDoc, id)).items.find((item) => item.entry?.kind === COUNCIL_REPORT_ENTRY);

const LANDING = 'End your turn; a message says what landed.';

// What holds the stage while a run works, or while its changes wait to land.
const waitFor = ({ council, phase }: Pick<CouncilRun, 'council' | 'phase'>) => {
  if (phase === 'decide')
    return `The ${council} council's changes wait for the owner to pick what to apply. ${LANDING}`;

  return phase === 'apply'
    ? `The ${council} council is applying its changes. ${LANDING}`
    : `The ${council} council is still working. End your turn; its report arrives as a message.`;
};

/**
 * Why the stage can't be reported or left yet: a council of it still works, or its report waits
 * to be read.
 */
export const councilWait = async (tx: Tx, id: ConversationId) => {
  const working = await workingCouncil(tx, id);

  if (working) return waitFor(working);

  const { proposal } = await tx.doc(CouncilDoc, id);

  if (proposal?.stage)
    return `The ${proposal.council} council's card waits for the owner to start or dismiss it. End your turn; its report arrives as a message.`;

  return (await queuedReport(tx, id))
    ? "A council's report is waiting for you. End your turn to read it first."
    : undefined;
};

// A run whose record waits on its coordinator: one that works, or a pick being landed.
const awaitsCoordinator = (run: StoredCouncilRun) =>
  isWorking(run) || (run.phase === 'decide' && run.decision?.state === 'running');

/** The runs whose coordinator ended without closing them, as one that faulted does. */
export const orphanedRuns = async (tx: Tx, runs: readonly StoredCouncilRun[]) => {
  const orphaned = new Set<string>();

  for (const run of runs)
    if (awaitsCoordinator(run) && !(await coordinatorAlive(tx, run))) orphaned.add(run.id);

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
    if (!orphaned.has(run.id)) continue;

    if (isWorking(run)) {
      markStopped(run, now);
      run.phase = 'failed';
      run.error ??= 'The council stopped before it finished.';
    } else if (run.phase === 'decide' && run.decision?.state === 'running')
      Object.assign(run.decision, { state: 'failed', error: APPLY_STOPPED });
  }

  return council;
};
