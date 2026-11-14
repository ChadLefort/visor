import type { BoardCard } from '@visor/shared/tasks/task-board';
import type { ContextMenuItem, ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { copyText } from '@visor/ui/useCopy';
import { Copy, GitPullRequest, MessageSquare, Pencil, Play, Trash2 } from 'lucide-react';

import { pullLabel, ticketPulls } from '@/web/ci/pulls';

type CardMenu = {
  card: BoardCard;
  moveMenu: ContextMenuItem;
  canStart: boolean;
  onOpen: () => void;
  onStart: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

// The card's right-click menu: what you can do with it, where it can go, and how to remove it.
export const cardMenuSections = ({
  card,
  moveMenu,
  canStart,
  onOpen,
  onStart,
  onEdit,
  onDelete,
}: CardMenu): ContextMenuSections => {
  const draft = card.task && !card.task.ticketKey && !card.ticket;
  const pulls = card.ticket ? ticketPulls(card.ticket) : [];

  return [
    [
      card.ticket && {
        id: 'open',
        label: 'Open conversation',
        icon: MessageSquare,
        onAction: onOpen,
      },
      draft && {
        id: 'start',
        label: 'Start',
        icon: Play,
        isDisabled: !canStart,
        onAction: onStart,
      },
      draft && { id: 'edit', label: 'Edit', icon: Pencil, onAction: onEdit },
    ],
    [moveMenu],
    [
      card.source === 'jira' && {
        id: 'copy-key',
        label: 'Copy ticket key',
        icon: Copy,
        onAction: () => void copyText(card.id),
      },
      ...pulls.map((pull, index) => ({
        id: `pull-request-${index}`,
        label: `Open pull request ${pullLabel(pull, pulls)}`,
        icon: GitPullRequest,
        onAction: () => window.open(pull.url, '_blank', 'noopener,noreferrer'),
      })),
    ],
    [
      card.source === 'local' &&
        card.task && {
          id: 'delete',
          label: 'Delete task',
          icon: Trash2,
          tone: 'danger',
          onAction: onDelete,
        },
    ],
  ];
};
