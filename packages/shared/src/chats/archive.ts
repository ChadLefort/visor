import * as z from 'zod/mini';

import { chatTickets } from './chats';
import type { Ticket } from './ticket';

const KeySchema = z.string().check(z.minLength(1), z.maxLength(300));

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

type Listed = { key: string; archivedAt?: string; runOf?: { key: string } };

export const removeTakesRuns = (
  item: { key: string; runs?: readonly unknown[] },
  conversations: readonly Listed[],
) =>
  Boolean(item.runs?.length) ||
  conversations.some((each) => each.runOf?.key === item.key && !isArchived(each));

const ARCHIVED_PAGE = 50;

export const ARCHIVED_MAX = 200;

export const ARCHIVED_KEYS_MAX = 50;

// A query string gives one key as a string and several as a list.
const KeysSchema = z.pipe(
  z.union([KeySchema, z.array(KeySchema)]),
  z.transform((keys) => (typeof keys === 'string' ? [keys] : keys)),
);

export const ArchivedQuerySchema = z.object({
  limit: z._default(
    z.coerce.number().check(z.int(), z.minimum(1), z.maximum(ARCHIVED_MAX)),
    ARCHIVED_PAGE,
  ),
  cursor: z.optional(z.string().check(z.maxLength(400))),
  q: z.optional(z.string().check(z.maxLength(200))),
  keys: z.optional(
    z.pipe(KeysSchema, z.array(KeySchema).check(z.minLength(1), z.maxLength(ARCHIVED_KEYS_MAX))),
  ),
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

export type ArchivedPage = { items: Ticket[]; total: number; next?: string };

type Searchable = {
  key: string;
  summary: string;
  repository?: string;
  branch?: string;
  linkedTicket?: { key: string; summary?: string };
  linkedTickets?: { key: string; summary?: string }[];
};

type ProjectName = (path: string) => string | undefined;

export const conversationWords = (item: Searchable, projectName: ProjectName) =>
  [
    item.summary,
    item.key,
    ...chatTickets(item).flatMap(({ key, summary }) => [key, summary]),
    item.repository,
    item.repository ? projectName(item.repository) : undefined,
    item.branch,
  ].filter((value) => value !== undefined);

export const matchesConversation = (item: Searchable, query: string, projectName: ProjectName) => {
  const text = query.trim().toLowerCase();

  return conversationWords(item, projectName).some((value) => value.toLowerCase().includes(text));
};
