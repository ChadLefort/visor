import { useHex } from '@visor/cli-shared/theme/colors';
import { statusLine, waitingWords } from '@visor/shared/needs-you/needs-you-words';

import type { LeaderItem } from '../keys/leader';
import { useChat } from '../screen/store';
import type { ChatGroup } from '../sidebar/chat-groups';
import { ChatMark } from '../sidebar/ChatRow';
import { Picker } from './Picker';

type PaletteProps = {
  groups: readonly ChatGroup[];
  commands?: readonly LeaderItem[];
};

const DETAIL_SHOWN = 26;

const clip = (text: string) =>
  text.length > DETAIL_SHOWN ? `${text.slice(0, DETAIL_SHOWN - 1)}…` : text;

export const Palette = ({ groups, commands = [] }: PaletteProps) => {
  const hex = useHex();
  const openChat = useChat((state) => state.openChat);

  const items = [
    ...groups.flatMap(({ id, label, items: tickets }) =>
      tickets.map((ticket) => ({
        id: ticket.key,
        label: ticket.summary,
        detail: clip(id === 'needs-you' ? waitingWords(ticket) : statusLine(ticket)),
        group: label,
        mark: <ChatMark ticket={ticket} />,
        also: `${ticket.key} ${ticket.branch ?? ''}`,
        run: () => openChat(ticket.key),
      })),
    ),
    ...commands
      .filter(({ key }) => key !== 'o')
      .map(({ key, label, icon, color, run }) => ({
        id: `command-${key}`,
        label,
        detail: `space ${key}`,
        group: 'Commands',
        mark: <span fg={hex[color]}>{icon}</span>,
        run,
      })),
  ];

  return (
    <Picker
      title={commands.length ? 'Go to' : 'Needs you'}
      about={commands.length ? 'Switch chats or run a command' : undefined}
      wide
      items={items}
      empty="Nothing needs you right now."
    />
  );
};
