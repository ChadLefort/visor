import type { ContextMenuItem, ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { Pencil, Trash2 } from 'lucide-react';

import type { useConversationRowActions } from '~/web/conversation-actions/useConversationRowActions';

export const chatMenu = (
  actions: ReturnType<typeof useConversationRowActions>,
  openInPane: ContextMenuItem | undefined,
  onRename?: () => void,
): ContextMenuSections => [
  [
    openInPane,
    actions.pin,
    actions.snoozeItem,
    actions.archiveItem,
    ...actions.move,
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
