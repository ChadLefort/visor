import * as z from 'zod/mini';

import { isChat } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';

export const SectionIdSchema = z.union([
  z.literal('chats'),
  z.literal('unsorted'),
  z.custom<`project:${string}`>((id) => typeof id === 'string' && id.startsWith('project:')),
]);

export type SectionId = z.infer<typeof SectionIdSchema>;

// oxlint-disable-next-line visor/comments -- iOS and web read the dashboard's sections by this
/**
 * A sidebar section's chats and tickets in their saved order. It holds every open one that lives
 * there, including those a client shows above it, like pinned ones or ones that need the owner, so
 * each goes back to its place when it leaves there.
 */
export const SectionSchema = z.object({ id: SectionIdSchema, keys: z.array(z.string()) });

export type Section = z.infer<typeof SectionSchema>;

export const projectSection = (path: string) => `project:${path}` as const;

export const sectionProject = (id: SectionId) =>
  id.startsWith('project:') ? id.slice('project:'.length) : undefined;

export const sectionOf = (item: Partial<Pick<Ticket, 'kind' | 'repository'>>): SectionId =>
  item.repository ? projectSection(item.repository) : isChat(item) ? 'chats' : 'unsorted';
