import { isChat, remoteWaitingLabel, stageNameOf } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { runsWaitingReason } from '../workflow/orchestration';
import { linkedPlace } from './priority';
import type { RemoteItem } from './priority';

const plainBlocker = (blocker: string) =>
  blocker
    .replaceAll(/<\/?harness>/g, '')
    .replaceAll(/^\s*\[\w+\]\s*/gm, '')
    .trim() || 'Blocked';

const lastResult = (ticket: Ticket) => {
  const result = ticket.results.at(-1);

  return result && `${stageNameOf(ticket, result.stage)} ${result.outcome}`;
};

const approvalWords = (ticket?: Ticket) => (ticket && lastResult(ticket)) || 'Waiting for approval';

export const waitingWords = (item: Ticket | RemoteItem) => {
  const ticket = 'results' in item ? item : undefined;

  if (item.remoteWaiting) return remoteWaitingLabel(item.remoteWaiting);

  const runs = runsWaitingReason(item);

  if (runs) return runs;

  if (item.status === 'blocked') return ticket?.blocker ? plainBlocker(ticket.blocker) : 'Blocked';

  if (item.question) return item.question;

  if (item.status === 'approval') return approvalWords(ticket);

  return item.status === 'completed' || item.unseenCompletion ? 'Finished' : 'Replied';
};

export const linkedWords = (item: RemoteItem) =>
  item.remoteWaiting ? waitingWords(item) : `${linkedPlace(item).name} · ${waitingWords(item)}`;

export const statusLine = (ticket: Ticket) => {
  const stage = stageNameOf(ticket, ticket.stage);

  switch (ticket.status) {
    case 'approval':
      return approvalWords(ticket);
    case 'blocked':
      return `Blocked in ${stage}`;
    case 'running':
      return isChat(ticket) ? 'Working' : stage;
    case 'stopped':
      return 'Stopped';
    case 'completed':
      return 'Finished';
    case 'waiting':
      if (ticket.question) return 'Asked a question';

      return isChat(ticket) ? 'Replied' : `${stage} · replied`;
  }
};
