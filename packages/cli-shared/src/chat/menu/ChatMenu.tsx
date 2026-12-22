import { usePane } from '@visor/cli-shared/app/pane';
import type { View } from '@visor/cli-shared/app/view';
import { Header } from '@visor/cli-shared/components/Header';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { Line } from '@visor/cli-shared/components/Line';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';
import { statusLine } from '@visor/shared/needs-you/needs-you-words';

import { useLiveDashboard } from '../backend/live';
import { chatGroups } from '../sidebar/chat-groups';
import { ChatMark } from '../sidebar/ChatRow';
import { useChatPlace } from '../start/place';

const NEW_CHAT = 'new-chat';
const MENU_CHROME = 7;

type ChatMenuProps = {
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

const NewChatLabel = ({ focused }: { focused: boolean }) => {
  const hex = useHex();

  return (
    <text fg={focused ? hex.primary : hex.text}>
      <span fg={hex.success}>{icons.plus}</span>
      {'  New chat'}
    </text>
  );
};

type ChatLabelProps = { ticket: Ticket; width: number; focused: boolean };

const ChatLabel = ({ ticket, width, focused }: ChatLabelProps) => {
  const hex = useHex();

  return (
    <box width={width}>
      <Line fg={focused ? hex.primary : hex.text}>
        <ChatMark ticket={ticket} />
        {`  ${ticket.summary}`}
        <span fg={hex.muted}>{`  ${statusLine(ticket)}`}</span>
      </Line>
    </box>
  );
};

const newChatLabel = (focused: boolean) => <NewChatLabel focused={focused} />;

const chatLabel = (ticket: Ticket, width: number, focused: boolean) => (
  <ChatLabel ticket={ticket} width={width} focused={focused} />
);

export const ChatMenu = ({ onNavigate, onBack, initialRestore }: ChatMenuProps) => {
  const hex = useHex();
  const { height, width } = usePane();
  const { dashboard, connection } = useLiveDashboard();
  const place = useChatPlace();
  const chats = chatGroups(dashboard, place).flatMap(({ items }) => items);

  const note = () => {
    if (connection.error) return connection.error;

    return dashboard ? `In ${place?.name ?? 'this folder'}` : 'Reading the chats...';
  };

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <Header icon={icons.chat} title="Chat" />
      <text fg={connection.error ? hex.error : hex.muted}>{note()}</text>
      <SelectMenu
        items={[
          {
            label: 'New chat',
            value: NEW_CHAT,
            renderLabel: newChatLabel,
          },
          ...chats.map((ticket) => ({
            label: ticket.summary,
            value: ticket.key,
            renderLabel: (focused: boolean) => chatLabel(ticket, width - 4, focused),
          })),
        ]}
        initialRestore={initialRestore}
        visibleCount={Math.max(3, height - MENU_CHROME)}
        onBack={onBack}
        onSelect={(value, restore) =>
          onNavigate(
            { name: 'chat', key: value === NEW_CHAT ? undefined : value, fromMenu: true },
            restore,
          )
        }
      />
      <box flexGrow={1} />
      <KeyHint
        hints={[
          { key: 'j/k', label: 'Move' },
          { key: 'enter', label: 'Open' },
          { key: 'q', label: 'Back' },
        ]}
      />
    </box>
  );
};
