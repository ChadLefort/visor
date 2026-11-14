import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { Pencil, Trash2 } from 'lucide-react';

import type { useConversationRowActions } from '@/web/conversation-actions/useConversationRowActions';

/** A chat row's menu. Rows that show the chat's own title also rename it. */
export const chatMenu = (
  actions: ReturnType<typeof useConversationRowActions>,
  onRename?: () => void,
): ContextMenuSections => [
  [
    actions.pin,
    actions.snoozeItem,
    actions.archiveItem,
    onRename && { id: 'rename', label: 'Rename', icon: Pencil, onAction: onRename },
  ],
  [
    {
      id: 'delete',
      label: 'Remove chat',
      icon: Trash2,
      tone: 'danger',
      onAction: () => actions.setRemoving(true),
    },
  ],
];
