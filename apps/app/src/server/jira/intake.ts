import { boardProjects, boardStatuses, orList } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import type { CreateTicket } from '@visor/shared/types';

import { JIRA_PAGE_LIMIT, jiraReadMessage } from './jira';
import type { JiraReader } from './jira';

export class JiraIntakeError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 503 = 400,
  ) {
    super(message);
    this.name = 'JiraIntakeError';
  }
}

const readAssignedTickets = async (signal: AbortSignal, read: JiraReader) => {
  signal.throwIfAborted();
  let tickets: CreateTicket[];

  try {
    tickets = await read(signal);
  } catch (error) {
    signal.throwIfAborted();
    throw new JiraIntakeError(jiraReadMessage(error), 503);
  }

  signal.throwIfAborted();

  if (tickets.length >= JIRA_PAGE_LIMIT) {
    throw new JiraIntakeError('Jira reached the page limit. Narrow the query before trying again.');
  }

  return tickets;
};

export const refreshAssignedTickets = async (signal: AbortSignal, read: JiraReader) =>
  (await readAssignedTickets(signal, read)).map(({ key, summary }) => ({ key, summary }));

export const startAssignedTicket = async <T>(
  key: string,
  intake: (ticket: CreateTicket) => Promise<T>,
  signal: AbortSignal,
  read: JiraReader,
  board: JiraBoard,
): Promise<T> => {
  if (!board.projectKeys.some((project) => new RegExp(`^${project}-\\d+$`).test(key))) {
    throw new JiraIntakeError(`Select an assigned ${boardProjects(board)} ticket.`);
  }

  // A saved baseline is not authority to start a ticket whose assignment or status changed.
  const candidates = await readAssignedTickets(signal, read);
  const ticket = candidates.find((candidate) => candidate.key === key);

  if (!ticket) {
    throw new JiraIntakeError(
      `This ticket is no longer assigned to you in ${orList(boardStatuses(board, 'building'))}. Refresh assigned tickets.`,
    );
  }

  return intake(ticket);
};
