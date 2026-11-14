import { PULL_REQUEST_URL } from '@visor/shared/github';
import type { PullRequest, Ticket } from '@visor/shared/types';

/** A conversation's pull requests, in order; an older ticket with only its current one lists that. */
export const ticketPulls = (ticket: Pick<Ticket, 'pullRequest' | 'pullRequests'>): PullRequest[] =>
  ticket.pullRequests ?? (ticket.pullRequest ? [ticket.pullRequest] : []);

/** `repo#12`, short enough for a button; the owner shows when two repositories share a name. */
export const pullLabel = (pull: PullRequest, all: PullRequest[] = [pull]) => {
  const [, owner = '', repo = ''] = PULL_REQUEST_URL.exec(pull.url) ?? [];

  const shared = all.some(
    (other) =>
      other.url !== pull.url &&
      PULL_REQUEST_URL.exec(other.url)?.[2] === repo &&
      PULL_REQUEST_URL.exec(other.url)?.[1] !== owner,
  );

  return repo ? `${shared ? `${owner}/` : ''}${repo}#${pull.number}` : `#${pull.number}`;
};
