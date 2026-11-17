import type { Context } from '@earendil-works/chord/context';
import {
  type ConversationId,
  defineDoc,
  type DocumentReader,
  InboxDoc,
  type TaskId,
  type Tx,
} from '@earendil-works/pi-durable';
import {
  type Council,
  type CouncilMember,
  type CouncilMode,
  type CouncilProposal,
  type CouncilRun,
  CouncilSchema,
} from '@visor/shared/council';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { AgentsDoc } from '@/server/workflow/subagents/documents';

import { removeOnce } from './worktrees';

/**
 * A member as the run keeps it: what the panel shows, and its answer for the reviewers. A worker
 * of a council that makes changes also keeps its worktree, the commit its changes are measured
 * from, and the file its changes were saved to.
 */
export type StoredMember = CouncilMember & {
  output?: string;
  worktree?: string;
  base?: string;
  patch?: string;
};

/** What the council's file gave the proposal: its shared task, and where it came from. */
type Source = { body: string; path: string };

/** `stage` is set on the card a stage put up as it began, which holds that stage until it goes. */
export type StoredProposal = CouncilProposal & Pick<Source, 'body'> & { stage?: string };

/**
 * A run as its conversation keeps it: what the owner sees, the lineup and task it started with,
 * and its coordinator's task.
 */
export type StoredCouncilRun = Omit<CouncilRun, 'members'> &
  Source & {
    members: StoredMember[];
    lineup: CouncilProposal['lineup'];
    /** The task carrying it out now: its coordinator, then the one landing the owner's pick. */
    coordinator?: string;
    /** `changes` only: the conversation's worktree, which the workers' copies come from. */
    primary?: string;
    /** `changes` only: the folder holding each worker's saved changes. */
    patches?: string;
  };

/** A conversation's councils: the lineup waiting for Start, and the runs it started, newest last. */
export const CouncilDoc = defineDoc<{ proposal?: StoredProposal; runs: StoredCouncilRun[] }>({
  kind: 'durable.council',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ runs: [] }),
});

export const findRun = (runs: readonly StoredCouncilRun[], id: string) =>
  runs.find((run) => run.id === id);

/** A plain copy of one of the conversation's runs, as it stands. */
export const readRun = async (
  read: DocumentReader & { conversationId: ConversationId },
  runId: string,
  context: Context,
) => {
  const doc = await read.snapshot(CouncilDoc, read.conversationId, context);
  const run = doc && findRun(doc.runs, runId);

  if (!run) throw new Error('The council run is missing.');

  return structuredClone(run);
};

/** How a council's report shows in its conversation, as a subagent's report does. */
export const COUNCIL_REPORT_ENTRY = 'durable.council-report';

const WORKING: readonly CouncilRun['phase'][] = ['workers', 'reviewers', 'apply'];

/** Whether a run's record says it works; its coordinator's task has the last word. */
export const isWorking = (run: Pick<CouncilRun, 'phase'>) => WORKING.includes(run.phase);

const LIVE_TASK = ['pending', 'running', 'waiting', 'sleeping', 'completing'];

/** Whether the task carrying a run out is still alive. */
export const taskAlive = async (tx: Tx, task: string | undefined) => {
  const found = task === undefined ? undefined : await tx.task(Number(task) as TaskId);

  return Boolean(found && LIVE_TASK.includes(found.state.status));
};

/**
 * Whether a run still works: its record says so and its coordinator is alive. A coordinator that
 * faulted leaves its record behind, which then holds nothing up.
 */
const runWorking = async (tx: Tx, run: Pick<StoredCouncilRun, 'phase' | 'coordinator'>) =>
  isWorking(run) && (await taskAlive(tx, run.coordinator));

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

// A pick whose task ended without saying how it went, as one that faulted does, failed.
const deadPick = async (tx: Tx, run: StoredCouncilRun) =>
  run.phase === 'decide' &&
  run.decision?.state === 'running' &&
  !(await taskAlive(tx, run.coordinator));

/**
 * The councils as the owner sees them now: a run whose coordinator ended without closing it, as
 * one that faulted does, shows as failed rather than working for ever, and its workers'
 * worktrees go; a pick whose task ended that way shows as failed, for the owner to pick again.
 */
export const readPublicCouncil = async (tx: Tx, id: ConversationId) => {
  const doc = await tx.doc(CouncilDoc, id);
  const council = publicCouncil(doc);

  for (const [index, run] of council.runs.entries()) {
    const stored = doc.runs[index];

    if (stored && run.decision && (await deadPick(tx, stored)))
      Object.assign(run.decision, { state: 'failed', error: APPLY_STOPPED });

    if (!stored || !isWorking(stored) || (await runWorking(tx, stored))) continue;

    markStopped(run, Date.now());
    run.phase = 'failed';
    run.error ??= 'The council stopped before it finished.';
    removeOnce(stored);
  }

  return council;
};

const REVIEW_ONLY =
  'You are a member of a review council, which only reads: run nothing that changes files or Git state, and put what should change in your answer.';

const REVIEWER =
  "You review a council's workers, which only reads: run nothing that changes files or Git state, and put what should change in your answer.";

/**
 * What a member may change: nothing, and why; its own worktree, for a worker of a council that
 * makes changes; or what any subagent may, for the Apply agent.
 */
export type MemberRule = { block: string } | { worktree: string } | undefined;

// What each kind of council lets its members change, by run mode.
const MEMBER_RULES: Record<CouncilMode, (member: StoredMember | undefined) => MemberRule> = {
  review: () => ({ block: REVIEW_ONLY }),
  changes: (member) => {
    if (member?.role === 'apply') return undefined;

    return member?.role === 'worker' && member.worktree
      ? { worktree: member.worktree }
      : { block: REVIEWER };
  },
};

/** What a council's member may change, or nothing for a conversation that isn't one. */
export const councilMemberRule = async (
  read: DocumentReader,
  owner: ConversationId,
  member: ConversationId,
  context: Context,
): Promise<MemberRule> => {
  const agents = (await read.snapshot(AgentsDoc, owner, context))?.agents ?? {};

  const [id, record] =
    Object.entries(agents).find(([, agent]) => agent.conversationId === member) ?? [];

  if (!record?.council) return undefined;

  const runs = (await read.snapshot(CouncilDoc, owner, context))?.runs ?? [];
  const run = runs.find((each) => each.id === record.council);

  return MEMBER_RULES[run?.mode ?? 'review'](run?.members.find((each) => each.agent === id));
};
