import * as z from 'zod/mini';

import { chatTickets } from './chats';
import { TicketSchema } from './types';

const KeySchema = z.string().check(z.minLength(1), z.maxLength(300));

/** Archives a conversation, or brings it back. */
export const ArchiveRequestSchema = z.object({ key: KeySchema, archived: z.boolean() });

export type ArchiveRequest = z.infer<typeof ArchiveRequestSchema>;

export const AUTO_ARCHIVE_MAX = 200;

/**
 * Conversations whose work shipped, each with what says so, like its Jira ticket's status. A reason
 * archives a conversation once, so one the owner brings back stays until a new reason comes.
 */
export const AutoArchiveRequestSchema = z.object({
  items: z
    .array(z.object({ key: KeySchema, reason: z.string().check(z.minLength(1), z.maxLength(600)) }))
    .check(z.minLength(1), z.maxLength(AUTO_ARCHIVE_MAX)),
});

export type AutoArchiveRequest = z.infer<typeof AutoArchiveRequestSchema>;

export const isArchived = (item: { archivedAt?: string }) => Boolean(item.archivedAt);

/** How many archived conversations one page holds unless it asks for another number. */
export const ARCHIVED_PAGE = 50;

/** As many keys as one look-up names, like the archived chats a page links to. */
export const ARCHIVED_KEYS_MAX = 50;

// A query string gives one key as a string and several as a list.
const KeysSchema = z.pipe(
  z.union([KeySchema, z.array(KeySchema)]),
  z.transform((keys) => (typeof keys === 'string' ? [keys] : keys)),
);

/**
 * A page of archived conversations, most recently archived first. `cursor` is the last page's
 * `next`; `q` finds them as the sidebar's search does; `keys` names the ones a page needs; `linked`
 * keeps to the ones on a Jira issue or pull request.
 */
export const ArchivedQuerySchema = z.object({
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(200)), ARCHIVED_PAGE),
  cursor: z.optional(z.string().check(z.maxLength(400))),
  q: z.optional(z.string().check(z.maxLength(200))),
  keys: z.optional(
    z.pipe(KeysSchema, z.array(KeySchema).check(z.minLength(1), z.maxLength(ARCHIVED_KEYS_MAX))),
  ),
  /** A Jira key or pull request URL the conversations work on, for its Linked work. */
  linked: z.optional(z.string().check(z.minLength(1), z.maxLength(400))),
});

export type ArchivedQuery = z.infer<typeof ArchivedQuerySchema>;

/**
 * Asks which of some conversations are still on the board, open or archived. Only this says a
 * conversation is gone, for clearing what it leaves behind on a device, like a browser's sign-ins.
 */
export const ExistQuerySchema = z.object({
  keys: z.pipe(
    KeysSchema,
    z.array(KeySchema).check(z.minLength(1), z.maxLength(ARCHIVED_KEYS_MAX)),
  ),
});

export type ExistQuery = z.infer<typeof ExistQuerySchema>;

/** The asked keys still on the board; one left out is gone. */
export const ExistAnswerSchema = z.object({ keys: z.array(z.string()) });

export const ArchivedPageSchema = z.object({
  /** Each carries `archivedAt`. */
  items: z.array(TicketSchema),
  /** How many archived conversations match, on this page and the ones after it and before it. */
  total: z.number(),
  /** The cursor for the next page, while there is one. */
  next: z.optional(z.string()),
});

export type ArchivedPage = z.infer<typeof ArchivedPageSchema>;

type Searchable = {
  key: string;
  summary: string;
  repository?: string;
  branch?: string;
  linkedTicket?: { key: string; summary?: string };
  linkedTickets?: { key: string; summary?: string }[];
};

/**
 * Whether a conversation has the text in its summary, key, linked tickets, repository, project or
 * branch. The sidebar's search and the archived list's `q` both find conversations with it.
 */
export const matchesConversation = (
  item: Searchable,
  query: string,
  projectName: (path: string) => string | undefined,
) => {
  const text = query.trim().toLowerCase();

  return [
    item.summary,
    item.key,
    ...chatTickets(item).flatMap(({ key, summary }) => [key, summary]),
    item.repository,
    item.repository ? projectName(item.repository) : undefined,
    item.branch,
  ].some((value) => value?.toLowerCase().includes(text));
};
