import { createHash } from 'node:crypto';

import { linkedPartitionName } from '@visor/shared/browser-partition';

const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 16);

/** The pane this computer keeps for one chat on a linked instance; only this backend builds it. */
export const linkedPartition = (origin: string, conversation: string) =>
  linkedPartitionName(hash(origin), hash(conversation));
