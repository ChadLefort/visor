import * as z from 'zod/mini';

import type { Dashboard } from './dashboard';
import type { Ticket } from './types';

const IdSchema = z.string().check(z.minLength(1), z.maxLength(300));

/** A finished response the owner opened, by its conversation's key. */
export const CompletionViewSchema = z.object({ key: IdSchema, completion: IdSchema });

export type CompletionView = z.infer<typeof CompletionViewSchema>;

export const CompletionViewResultSchema = z.object({
  ...CompletionViewSchema.shape,
  viewed: z.boolean(),
});

export type CompletionViewResult = z.infer<typeof CompletionViewResultSchema>;

export const withCompletionView = (
  ticket: Ticket,
  views: { trackingSince?: string; viewed: Record<string, string> },
): Ticket => {
  const completion = ticket.completion;

  // A chat another instance asked for reports there instead, so it's never unread here.
  if (
    ticket.linkedFrom ||
    ticket.runOf ||
    !completion ||
    !views.trackingSince ||
    completion.at < views.trackingSince ||
    views.viewed[ticket.conversationId] === completion.id
  )
    return ticket;

  return { ...ticket, unseenCompletion: true };
};

export const applyCompletionView = (
  dashboard: Dashboard,
  view: CompletionViewResult,
): Dashboard => {
  if (!view.viewed) return dashboard;

  const update = (ticket: Ticket): Ticket => {
    if (ticket.key !== view.key || ticket.completion?.id !== view.completion) return ticket;

    const { unseenCompletion: _unseen, ...rest } = ticket;

    return rest;
  };

  return {
    ...dashboard,
    tickets: dashboard.tickets.map(update),
    chats: dashboard.chats?.map(update),
  };
};
