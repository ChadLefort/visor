import type { CreateTicket } from '@visor/shared/chats/ticket';
import {
  boardProjects,
  boardStatuses,
  isBoardTicketKey,
  orList,
} from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';

import { JIRA_PAGE_LIMIT, jiraReadMessage } from './jira';
import type { JiraReader, JiraTicketReader } from './jira';

export class JiraIntakeError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 503 = 400,
  ) {
    super(message);
    this.name = 'JiraIntakeError';
  }
}

const readSafely = async <T>(signal: AbortSignal, load: () => Promise<T>) => {
  signal.throwIfAborted();

  try {
    const result = await load();

    signal.throwIfAborted();

    return result;
  } catch (error) {
    signal.throwIfAborted();
    throw new JiraIntakeError(jiraReadMessage(error), 503);
  }
};

const readAssignedTickets = async (signal: AbortSignal, read: JiraReader) => {
  const tickets = await readSafely(signal, () => read(signal));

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
  readOne?: JiraTicketReader,
): Promise<T> => {
  if (!isBoardTicketKey(board, key)) {
    throw new JiraIntakeError(`Select an assigned ${boardProjects(board)} ticket.`);
  }

  // A saved baseline is not authority to start a ticket whose assignment or status changed.
  const ticket = readOne
    ? await readSafely(signal, () => readOne(key, board, signal))
    : (await readAssignedTickets(signal, read)).find((candidate) => candidate.key === key);

  if (!ticket) {
    throw new JiraIntakeError(
      `This ticket is no longer assigned to you in ${orList(boardStatuses(board, 'building'))}. Refresh assigned tickets.`,
    );
  }

  return intake(ticket);
};
