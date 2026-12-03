import type { TodoInput } from '@visor/shared/todos/todo-list';

export type CapturedLinks = Pick<TodoInput, 'ticket' | 'project'> & {
  conversationKeys: readonly string[];
  urls: readonly string[];
  typedOff?: string;
};

export const NO_LINKS: CapturedLinks = { conversationKeys: [], urls: [] };

export const capturedTicket = (links: CapturedLinks, typed: string | undefined) =>
  links.ticket ?? (typed && typed !== links.typedOff ? typed : undefined);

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
