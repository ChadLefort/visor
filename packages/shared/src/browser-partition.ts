import * as z from 'zod/mini';

/** A ticket's saved browser profile, the only kind of partition a page can clear. */
export const BrowserPartitionSchema = z
  .string()
  .check(z.regex(/^persist:visor-[a-z0-9._-]{1,200}$/));

/** A pane this computer keeps for a linked instance's chat: hashes of the instance's origin and the chat. */
export const LINKED_PARTITION = /^persist:visor-linked-([0-9a-f]{16})-([0-9a-f]{16})$/;

export const LinkedPartitionSchema = z.string().check(z.regex(LINKED_PARTITION));

export const linkedPartitionName = (originHash: string, chatHash: string) =>
  `persist:visor-linked-${originHash}-${chatHash}`;
