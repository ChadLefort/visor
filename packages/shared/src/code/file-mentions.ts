import * as z from 'zod/mini';

import type { Ticket } from '../chats/ticket';

export const MAX_FILE_MENTIONS = 10;
export const MAX_FILE_CONTEXT_BYTES = 64 * 1024;

const PathSchema = z.string().check(z.minLength(1), z.maxLength(4096));

export const FileMentionSchema = z
  .object({ folder: PathSchema, path: PathSchema })
  .check(z.refine(({ folder: directory, path }) => !/[\p{Cc}]/u.test(directory + path)));

export type FileMention = z.infer<typeof FileMentionSchema>;

export const FileMentionsSchema = z.array(FileMentionSchema).check(z.maxLength(MAX_FILE_MENTIONS));

export const conversationDirectory = (ticket: Pick<Ticket, 'workspace' | 'repository'>) =>
  ticket.workspace || ticket.repository;
