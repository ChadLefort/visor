import { runsWaitingReason } from './orchestration';
import type { RemoteItem } from './priority';
import { isChat, remoteWaitingLabel, stageNameOf, type Ticket } from './types';

// A blocker a tool's failure made carries the harness's block for the model, like
// "<harness>\n[error] Tool screen_open is not available\n</harness>"; people read just the words.
const plainBlocker = (blocker: string) =>
  blocker
    .replaceAll(/<\/?harness>/g, '')
    .replaceAll(/^\s*\[\w+\]\s*/gm, '')
    .trim() || 'Blocked';

const lastResult = (ticket: Ticket) => {
  const result = ticket.results.at(-1);

  return result && `${stageNameOf(ticket, result.stage)} ${result.outcome}`;
};

// An approval waits on what its last stage came to, or on the approval itself.
const approvalWords = (ticket?: Ticket) => (ticket && lastResult(ticket)) || 'Waiting for approval';

/**
 * What a conversation waiting on the owner waits for, in the words Needs you rows, the web's lists
 * and push notifications all use: who it waits on elsewhere, its runs, the blocker, the question,
 * the last result or the approval it waits for, or that it finished or replied. A linked
 * instance's item carries no blocker or results.
 */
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

/**
 * A conversation's one short line, under it in the lists, the Live Activity and the widgets, as
 * `Ticket.statusLine` in the iPhone app words it too. What it waits on the owner for is in the
 * same words as above, short of a question's or a blocker's own text, which the Live Activity
 * shows in its detail line.
 */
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
