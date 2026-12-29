import type { Ticket } from '@visor/shared/chats/ticket';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';

export const ticketOf = ({ key, runOf }: Pick<Ticket, 'key' | 'runOf'>) => {
  if (runOf?.instance) return undefined;

  const ticket = runOf?.key ?? key;

  return CHAT_ID.test(ticket) ? undefined : ticket;
};

// oxlint-disable-next-line visor/comments -- what a login shell in a VM has once the owner gave it their GitHub token
export const hasGithubLogin = () => Boolean(process.env.GH_TOKEN);
