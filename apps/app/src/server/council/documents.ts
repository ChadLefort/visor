import type { Context } from '@earendil-works/chord/context';
import { type ConversationId, defineDoc, type DocumentReader } from '@earendil-works/pi-durable';
import type { CouncilMember, CouncilProposal, CouncilRun } from '@visor/shared/council';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';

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
