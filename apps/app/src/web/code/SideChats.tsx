import { isArchived } from '@visor/shared/archive';
import { conversationsOf } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { isChatKind } from '@visor/shared/types';
import { useCommands } from '@visor/ui/commands/registry';
import { IconButton } from '@visor/ui/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { MessageSquare, MessagesSquare } from 'lucide-react';
import { type FC, useState } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { useDashboard } from '~/web/data/dashboard';
import { openSideChat } from '~/web/side-chats/side-chat';
import '~/web/runs/assets/toolbar.css';

import { conversationsIn } from './ask-agent';

const LABEL = 'Side chats';

/** The folder's chats Send now would offer, still about, newest first. */
const sideChatsIn = (items: Ticket[], folder: string) =>
  conversationsIn(items, folder)
    .filter((item) => isChatKind(item.kind) && !isArchived(item))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/**
 * Brings a closed side chat back beside the code: the folder's one chat straight away, or a menu of
 * them when there are several. The button and its command are gone while the folder has none.
 */
export const SideChats: FC<{ folder: string }> = ({ folder }) => {
  const chats = sideChatsIn(conversationsOf(useDashboard().data), folder);
  const [menuOpen, setMenuOpen] = useState(false);
  const [only] = chats;
  const reopen = () => (chats.length === 1 && only ? openSideChat(only.key) : setMenuOpen(true));

  useCommands(
    chats.length
      ? [
          {
            id: 'side-chats',
            leader: 'leader.side-chats' as const,
            label: 'Reopen side chat',
            icon: MessagesSquare,
            run: reopen,
          },
        ]
      : [],
  );

  if (!only) return null;

  if (chats.length === 1)
    return (
      <IconButton label={LABEL} onPress={reopen}>
        <MessagesSquare size={17} aria-hidden="true" />
      </IconButton>
    );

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
