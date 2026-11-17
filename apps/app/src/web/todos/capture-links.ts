import type { TodoInput } from '@visor/shared/todo-list';

/**
 * What a to-do being captured links: a ticket and a project picked, each replacing the last,
 * chats and web links. A ticket key typed in the title links too, unless its chip was removed.
 */
export type CapturedLinks = Pick<TodoInput, 'ticket' | 'project'> & {
  conversationKeys: readonly string[];
  urls: readonly string[];
  /** A typed key whose chip was removed, so the title naming it doesn't link it. */
  typedOff?: string;
};

export const NO_LINKS: CapturedLinks = { conversationKeys: [], urls: [] };

/** The ticket the new to-do links: one picked, or else one typed that wasn't taken off. */
export const capturedTicket = (links: CapturedLinks, typed: string | undefined) =>
  links.ticket ?? (typed && typed !== links.typedOff ? typed : undefined);

/** The links as the new to-do's fields, leaving out what's empty. */
export const linkedInput = (
  links: CapturedLinks,
  typed: string | undefined,
): Partial<TodoInput> => {
  const ticket = capturedTicket(links, typed);

  return {
    ...(ticket ? { ticket } : {}),
    ...(links.project ? { project: links.project } : {}),
    ...(links.conversationKeys.length ? { conversationKeys: [...links.conversationKeys] } : {}),
    ...(links.urls.length ? { urls: [...links.urls] } : {}),
  };
};
