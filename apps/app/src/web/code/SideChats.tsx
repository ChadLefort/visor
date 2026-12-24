import { isArchived } from '@visor/shared/chats/archive';
import type { Ticket } from '@visor/shared/chats/ticket';
import { isChatKind } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { definition } from '@visor/shared/navigation/keybindings';
import { useCommands } from '@visor/ui/commands/registry';
import { IconButton } from '@visor/ui/controls/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { MessageSquare, MessagesSquare } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { useDashboard } from '~/web/data/dashboard';
import { openSideChat } from '~/web/side-chats/side-chat';
import '~/web/runs/assets/toolbar.css';

import { conversationsIn } from './ask-agent';

const LABEL = 'Side chats';

const sideChatsIn = (items: Ticket[], directory: string) =>
  conversationsIn(items, directory)
    .filter((item) => isChatKind(item.kind) && !isArchived(item))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

export const SideChats: FC<{ folder: string }> = ({ folder: directory }) => {
  const chats = sideChatsIn(conversationsOf(useDashboard().data), directory);
  const [menuOpen, setMenuOpen] = useState(false);
  const [only] = chats;
  const reopen = () => (chats.length === 1 && only ? openSideChat(only.key) : setMenuOpen(true));

  useCommands(
    chats.length
      ? [
          {
            id: 'side-chats',
            leader: 'leader.side-chats' as const,
            label: definition('leader.side-chats').label,
            icon: MessagesSquare,
            run: reopen,
          },
        ]
      : [],
  );

  if (!only) return null;

  if (chats.length === 1) {
    return (
      <IconButton label={LABEL} onPress={reopen}>
        <MessagesSquare size={17} aria-hidden="true" />
      </IconButton>
    );
  }

  return (
    <MenuTrigger isOpen={menuOpen} onOpenChange={setMenuOpen}>
      <IconButton label={LABEL}>
        <MessagesSquare size={17} aria-hidden="true" />
      </IconButton>
      <ResponsivePopover title={LABEL} className="run-actions-popover" placement="bottom start">
        <Menu
          className="run-actions-menu"
          aria-label={LABEL}
          autoFocus="first"
          items={chats}
          onAction={(key) => openSideChat(String(key))}
        >
          {({ key, summary, updatedAt }) => (
            <MenuItem id={key} textValue={summary} className="menu-option-plain">
              <MessageSquare size={15} aria-hidden="true" />
              <Text slot="label">{summary}</Text>
              <Text slot="description">{relativeTime(updatedAt)}</Text>
            </MenuItem>
          )}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
