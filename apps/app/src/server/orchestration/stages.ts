import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { findStage, type WorkflowConfig } from '@visor/shared/workflow-config';

import type { StoredItem } from '@/server/workflow/documents';

import { SplitDoc, unsettledRuns } from './documents';

const SPLIT_WAITS =
  "Not recorded: this stage ends when the owner presses Start on the split you proposed with `propose_split`, and Visor moves the work on then. If you haven't proposed it yet, do that; otherwise end your turn.";

/**
 * Why the stage can't be reported yet: the stage that waits for Start ends only when the owner
 * starts the split, and the one that started runs only once none of them works or waits.
 */
export const splitWait = async (
  tx: Tx,
  id: ConversationId,
  item: StoredItem,
  workflow: WorkflowConfig,
) => {
  const kind = findStage(workflow, item.stage)?.kind;

  if (kind === 'split') return SPLIT_WAITS;

  if (kind !== 'runs') return undefined;

  if ((await tx.doc(SplitDoc, id)).proposal)
    return 'Not recorded yet: the parts you proposed wait for the owner to press Start. End your turn.';

  const unsettled = await unsettledRuns(tx, id);

  return unsettled.length
    ? `Not recorded yet: ${unsettled.map((run) => `"${run.title}"`).join(', ')} ${unsettled.length === 1 ? 'is' : 'are'} still working or waiting on the owner. End your turn; each run reports here as it goes. Report this stage once every run has handed back or been stopped.`
    : undefined;
};
