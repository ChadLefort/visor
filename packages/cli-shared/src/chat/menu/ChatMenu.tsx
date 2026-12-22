import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import { RowName } from '@visor/cli-shared/page/RowName';
import { RowsPage } from '@visor/cli-shared/page/RowsPage';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { itemNeed } from '@visor/shared/needs-you/listed-needs';

import { useLiveDashboard } from '../backend/live';
import { needRow } from '../needs/need-row';
import { chatGroups, groupChats } from '../sidebar/chat-groups';
import { useChatPlace } from '../sidebar/place';

export const ChatMenu = ({ onBack }: { onBack: () => void }) => {
  const hex = useHex();
  const openView = useOpenView();
  const { dashboard, connection } = useLiveDashboard();
  const place = useChatPlace();

  const openChat = (key?: string) => () => openView({ name: 'chat', key, fromMenu: true });

  const saying = () => {
    if (connection.error) return { text: connection.error, failed: true };

    return dashboard ? undefined : { text: 'Reading the chats...' };
  };

  const start: RowGroup = {
    id: 'start',
    label: 'Chat',
    note: `In ${place?.name ?? 'this folder'}`,
    says: saying(),
    rows: [
      {
        id: 'new',
        start: <RowName icon={icons.plus} color={hex.success} label="New chat" />,
        run: openChat(),
      },
    ],
  };

  const groups = chatGroups(dashboard, place).map(({ id, label, ...group }) => ({
    id,
    label,
    rows: groupChats([{ id, label, ...group }]).map((chat) =>
      needRow(itemNeed(chat), openChat(chat.key)),
    ),
  }));

  return (
    <RowsPage
      name="chats"
      groups={[start, ...groups]}
      acts={[{ key: 'n', label: 'New chat', run: openChat() }]}
      onBack={onBack}
    />
  );
};
