import { headingOf, sharedSections } from '@visor/cli-shared/app/sections';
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
import type { ChatGroup } from '../sidebar/chat-groups';
import { useChatPlace } from '../sidebar/place';

const LOOKS: Partial<Record<ChatGroup['id'], Pick<RowGroup, 'icon' | 'iconColor'>>> = {
  'needs-you': { icon: icons.flag, iconColor: 'warn' },
  pinned: { icon: icons.pin, iconColor: 'primary' },
  snoozed: { icon: icons.snooze, iconColor: 'muted' },
};

const PROJECT = { icon: icons.folder, iconColor: 'blue' } as const;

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
    ...headingOf(sharedSections.chat),
    id: 'start',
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
    ...(LOOKS[id] ?? PROJECT),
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
