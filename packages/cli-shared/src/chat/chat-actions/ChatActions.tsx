import { useHex } from '@visor/cli-shared/theme/colors';
import type { Ticket } from '@visor/shared/chats/ticket';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { BulkActions } from '../bulk-actions/BulkActions';
import { usePicked } from '../bulk-actions/usePicked';
import { Picker } from '../palette/Picker';
import { useChat } from '../screen/store';
import type { ChatPage, Overlay } from '../screen/store';
import type { ChatGroup } from '../sidebar/chat-groups';
import { ChatLinks } from './ChatLinks';
import { CopyTicket } from './CopyTicket';
import { MoveChat } from './MoveChat';
import { RemoveChat } from './RemoveChat';
import { SnoozeChat } from './SnoozeChat';
import { useChatActions } from './useChatActions';
import { useChatTicket } from './useChatTicket';

type PageProps = { ticket: Ticket; onLeave: () => void };

type Groups = readonly ChatGroup[];

const PAGES: Record<ChatPage, (props: PageProps) => ReactNode> = {
  snooze: SnoozeChat,
  'move-chat': MoveChat,
  'remove-chat': RemoveChat,
  'chat-links': ChatLinks,
  copy: CopyTicket,
};

const isPage = (overlay: Overlay): overlay is ChatPage => Object.hasOwn(PAGES, overlay);

const ActionsMenu = ({ ticket, groups, onLeave }: PageProps & { groups: Groups }) => {
  const hex = useHex();
  const [page, setPage] = useState<ChatPage>();
  const [last, setLast] = useState<ChatPage>();

  const actions = useChatActions(ticket.key, groups, (next) => {
    setLast(next);
    setPage(next);
  });

  if (page) {
    const Page = PAGES[page];

    return <Page ticket={ticket} onLeave={() => setPage(undefined)} />;
  }

  return (
    <Picker
      title="Chat actions"
      about={ticket.summary}
      searchable={false}
      initial={last}
      empty=""
      onLeave={onLeave}
      items={actions.map(({ icon, color, ...action }) => ({
        ...action,
        mark: <span fg={hex[color]}>{icon}</span>,
      }))}
    />
  );
};

export const ChatActions = ({ groups }: { groups: Groups }) => {
  const overlay = useChat((state) => state.overlay);
  const target = useChat((state) => state.target);
  const picked = usePicked();
  const open = useChat((state) => state.open);
  const ticket = useChatTicket(useChat(({ target, key }) => target ?? key));
  const leave = () => open();

  const fitsPicked =
    picked.length > 1 && (!target || picked.some((item) => item.ticket.key === target));

  if (overlay === 'bulk-snooze' || overlay === 'bulk-remove') return <BulkActions />;

  if (overlay === 'chat-actions' && fitsPicked) return <BulkActions />;

  if (!overlay || !ticket) return null;

  if (overlay === 'chat-actions') {
    return <ActionsMenu ticket={ticket} groups={groups} onLeave={leave} />;
  }

  if (!isPage(overlay)) return null;

  const Page = PAGES[overlay];

  return <Page ticket={ticket} onLeave={leave} />;
};
