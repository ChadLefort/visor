import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press, rightPress } from '@visor/cli-shared/components/press';
import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';

export const ChatMark = ({ ticket }: { ticket: Ticket }) => {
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

export const RowMenu = ({ onPress }: { onPress: () => void }) => {
  const hex = useHex();

  return (
    <text fg={hex.muted} flexShrink={0} onMouseUp={press(onPress)}>
      {` ${icons.more} `}
    </text>
  );
};

type ChatRowProps = {
  id: string;
  ticket: Ticket;
  current: boolean;
  selected: boolean;
  why?: string;
  folded: number;
  onOpen: () => void;
  onMenu: () => void;
};

export const ChatRow = (props: ChatRowProps) => {
  const { id, ticket, current, selected, why, folded, onOpen, onMenu } = props;
  const hex = useHex();

  return (
    <box
      id={id}
      flexDirection="column"
      flexShrink={0}
      paddingX={1}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseDown={rightPress(onMenu)}
      onMouseUp={press(onOpen)}
    >
      <box flexDirection="row" justifyContent="space-between" gap={1}>
        <Line
          fg={selected || current ? hex.primary : hex.text}
          attributes={current ? TextAttributes.BOLD : TextAttributes.NONE}
        >
          <ChatMark ticket={ticket} />
          {`  ${isChat(ticket) ? ticket.summary : `${ticket.key} ${ticket.summary}`}`}
        </Line>
        {folded > 0 && <text fg={hex.muted} flexShrink={0}>{`${icons.sitemap} ${folded}`}</text>}
        {(selected || current) && <RowMenu onPress={onMenu} />}
      </box>
      {why && (
        <Line fg={hex.muted} paddingLeft={3}>
          {why}
        </Line>
      )}
    </box>
  );
};
