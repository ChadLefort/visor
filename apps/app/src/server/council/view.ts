// The councils as the owner sees them, read in a commit. A run whose coordinator ended without
// closing it, as one that faulted does, also loses its workers' worktrees here: nothing of that run
// runs any more to remove them.
import type { ConversationId, Tx } from '@earendil-works/pi-durable';

import { isWorking, orphanedRuns, readPublicCouncil } from './coordinator';
import { CouncilDoc } from './documents';
import type { CouncilDependencies } from './sources';
import { removeOnce } from './worktrees';

export const readCouncilView = async (tx: Tx, id: ConversationId) => {
  const doc = await tx.doc(CouncilDoc, id);
  const orphaned = await orphanedRuns(tx, doc.runs);

  for (const run of doc.runs) if (orphaned.has(run.id) && isWorking(run)) removeOnce(run);

  return readPublicCouncil(doc, orphaned, Date.now());
};

/** The conversation's councils as the owner sees them. */
export const readCouncil = (
  dependencies: Pick<CouncilDependencies, 'harness' | 'context'>,
  id: ConversationId,
) => dependencies.harness().commit((tx) => readCouncilView(tx, id), dependencies.context);
