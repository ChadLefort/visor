import type { Context } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import type { ConversationId, DocumentReader } from '@earendil-works/pi-durable';
import type { CouncilMember, CouncilProposal, CouncilRun } from '@visor/shared/agents/council';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';

export type StoredMember = CouncilMember & {
  output?: string;
  worktree?: string;
  base?: string;
  patch?: string;
};

type Source = { body: string; path: string };

/** `stage` is set on the card a stage put up as it began, which holds that stage until it goes. */
export type StoredProposal = CouncilProposal & Pick<Source, 'body'> & { stage?: string };

export type StoredCouncilRun = Omit<CouncilRun, 'members'> &
  Source & {
    members: StoredMember[];
    lineup: CouncilProposal['lineup'];
    coordinator?: string;
    /** `changes` only: the conversation's worktree, which the workers' copies come from. */
    primary?: string;
    // oxlint-disable-next-line visor/comments
    /** `changes` only: the directory holding each worker's saved changes. */
    patches?: string;
  };

export const CouncilDoc = defineDoc<{ proposal?: StoredProposal; runs: StoredCouncilRun[] }>({
  kind: 'durable.council',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ runs: [] }),
});

export const findRun = (runs: readonly StoredCouncilRun[], id: string) =>
  runs.find((run) => run.id === id);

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

export const COUNCIL_REPORT_ENTRY = 'durable.council-report';
