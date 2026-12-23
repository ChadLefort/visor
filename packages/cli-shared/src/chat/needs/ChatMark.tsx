import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';

type Marked = Pick<Ticket, 'status' | 'question' | 'snoozedUntil' | 'unseenCompletion'> &
  Partial<Pick<Ticket, 'failure'>>;

export const ChatMark = ({ ticket }: { ticket: Marked }) => {
  const hex = useHex();

  if (ticket.status === 'running') return <Spin color={hex.info} />;

  if (ticket.failure || ticket.status === 'blocked') {
    return <span fg={hex.error}>{icons.warning}</span>;
  }

  if (ticket.status === 'approval') return <span fg={hex.warn}>{icons.pause}</span>;

  if (ticket.question) return <span fg={hex.blue}>{icons.question}</span>;

  if (ticket.snoozedUntil) return <span fg={hex.muted}>{icons.snooze}</span>;

  return ticket.unseenCompletion ? (
    <span fg={hex.primary}>{icons.circleFilled}</span>
  ) : (
    <span fg={hex.success}>{icons.checkmark}</span>
  );
};

export const PickedMark = () => <span fg={useHex().primary}>{icons.circleFilled}</span>;
