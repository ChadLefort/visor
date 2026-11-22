import { createHash } from 'node:crypto';

const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 16);

/** The pane this computer keeps for one chat on a linked instance; only this backend builds it. */
export const linkedPartition = (origin: string, conversation: string) =>
  `persist:visor-linked-${hash(origin)}-${hash(conversation)}`;
