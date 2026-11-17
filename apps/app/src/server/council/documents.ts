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

/** A member as the run keeps it: what the panel shows, and its answer for the reviewers. */
export type StoredMember = CouncilMember & { output?: string };

/** What the council's file gave the proposal: its shared task, and where it came from. */
type Source = { body: string; path: string };

export type StoredProposal = CouncilProposal & Pick<Source, 'body'>;

/**
 * A run as its conversation keeps it: what the owner sees, the lineup and task it started with,
 * and its coordinator's task.
 */
export type StoredCouncilRun = Omit<CouncilRun, 'members'> &
  Source & {
    members: StoredMember[];
    lineup: CouncilProposal['lineup'];
    coordinator?: string;
  };

/** A conversation's councils: the lineup waiting for Start, and the runs it started, newest last. */
export const CouncilDoc = defineDoc<{ proposal?: StoredProposal; runs: StoredCouncilRun[] }>({
  kind: 'durable.council',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ runs: [] }),
});

/** How a council's report shows in its conversation, as a subagent's report does. */
export const COUNCIL_REPORT_ENTRY = 'durable.council-report';

const WORKING: readonly CouncilRun['phase'][] = ['workers', 'reviewers'];

/** Whether a run's record says it works; its coordinator's task has the last word. */
export const isWorking = (run: Pick<CouncilRun, 'phase'>) => WORKING.includes(run.phase);

const LIVE_TASK = ['pending', 'running', 'waiting', 'sleeping', 'completing'];

/**
 * Whether a run still works: its record says so and its coordinator is alive. A coordinator that
 * faulted leaves its record behind, which then holds nothing up.
 */
const runWorking = async (tx: Tx, run: Pick<StoredCouncilRun, 'phase' | 'coordinator'>) => {
  if (!isWorking(run) || !run.coordinator) return false;

  const task = await tx.task(Number(run.coordinator) as TaskId);

  return Boolean(task && LIVE_TASK.includes(task.state.status));
};

/** The conversation's council run that still works, if one does. */
export const workingCouncil = async (tx: Tx, id: ConversationId) => {
  for (const run of (await tx.doc(CouncilDoc, id)).runs) if (await runWorking(tx, run)) return run;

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

/**
 * Why the stage can't be reported or left yet: a council of it still works, or its report waits
 * to be read.
 */
export const councilWait = async (tx: Tx, id: ConversationId) => {
  const working = await workingCouncil(tx, id);

  if (working)
    return `The ${working.council} council is still working. End your turn; its report arrives as a message.`;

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

/**
 * The councils as the owner sees them now: a run whose coordinator ended without closing it, as
 * one that faulted does, shows as failed rather than working for ever.
 */
export const readPublicCouncil = async (tx: Tx, id: ConversationId) => {
  const doc = await tx.doc(CouncilDoc, id);
  const council = publicCouncil(doc);

  for (const [index, run] of council.runs.entries()) {
    const stored = doc.runs[index];

    if (!stored || !isWorking(stored) || (await runWorking(tx, stored))) continue;

    markStopped(run, Date.now());
    run.phase = 'failed';
    run.error ??= 'The council stopped before it finished.';
  }

  return council;
};

// What each kind of council lets its members change. A review council's members only read; the
// workers of one that makes changes will each edit a worktree of their own, once that's built.
const MEMBER_REFUSALS: Record<CouncilMode, string | undefined> = {
  review:
    'You are a member of a review council, which only reads: run nothing that changes files or Git state, and put what should change in your answer.',
  changes:
    "Councils that make changes aren't ready yet, so you only read: put what should change in your answer.",
};

/** Why a council's member can't make a change, or nothing for a conversation that isn't one. */
export const councilMemberRefusal = async (
  read: DocumentReader,
  owner: ConversationId,
  member: ConversationId,
  context: Context,
) => {
  const agents = (await read.snapshot(AgentsDoc, owner, context))?.agents ?? {};
  const record = Object.values(agents).find((agent) => agent.conversationId === member);

  if (!record?.council) return undefined;

  const runs = (await read.snapshot(CouncilDoc, owner, context))?.runs ?? [];

  return MEMBER_REFUSALS[runs.find((run) => run.id === record.council)?.mode ?? 'review'];
};
