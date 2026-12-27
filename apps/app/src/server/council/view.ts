import type { ConversationId, Tx } from '@earendil-works/pi-durable';

import { orphanedRuns, readPublicCouncil, worksOnItsOwn } from './coordinator';
import { CouncilDoc } from './documents';
import type { CouncilDependencies } from './sources';
import { removeOnce } from './worktrees';

export const readCouncilView = async (tx: Tx, id: ConversationId) => {
  const doc = await tx.doc(CouncilDoc, id);
  const orphaned = await orphanedRuns(tx, doc.runs);

  for (const run of doc.runs) if (orphaned.has(run.id) && worksOnItsOwn(run)) removeOnce(run);

  return readPublicCouncil(doc, orphaned, Date.now());
};

export const readCouncil = (
  dependencies: Pick<CouncilDependencies, 'harness' | 'context'>,
  id: ConversationId,
) => dependencies.harness().commit((tx) => readCouncilView(tx, id), dependencies.context);
