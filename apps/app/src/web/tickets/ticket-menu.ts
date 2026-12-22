import { removeLabel } from '@visor/shared/chats/removal';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { TicketExternalLinks } from '@visor/shared/ci/view';
import { pullLabel } from '@visor/shared/github/pull-label';
import { ticketPulls } from '@visor/shared/home/dashboard';
import type { ContextMenuItem, ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { copyText } from '@visor/ui/controls/useCopy';
import {
  Copy,
  GitPullRequest,
  Link2,
  MessageSquare,
  SquareArrowOutUpRight,
  Trash2,
} from 'lucide-react';

type TicketMenu = {
  ticket: Ticket;
  onOpen: () => void;
  readLinks: () => Promise<TicketExternalLinks>;
  pin?: ContextMenuItem;
  snooze?: ContextMenuItem;
  archive?: ContextMenuItem;
  move?: ContextMenuItem[];
  onRemove?: () => void;
};

const openExternal = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

const copyLinkItem = (readLinks: TicketMenu['readLinks']): ContextMenuItem => ({
  id: 'copy-link',
  label: 'Copy ticket link',
  icon: Link2,
  onAction: () => {
    void readLinks()
      .then((links) => (links.jira.state === 'available' ? copyText(links.jira.url) : undefined))
      .catch(() => undefined);
  },
});

export const ticketMenuSections = ({
  ticket,
  onOpen,
  readLinks,
  pin,
  snooze,
  archive,
  move = [],
  onRemove,
}: TicketMenu): ContextMenuSections => {
  const pulls = ticketPulls(ticket);
  const jira = ticket.source === 'jira';

  return [
    [
      { id: 'open', label: 'Open conversation', icon: MessageSquare, onAction: onOpen },
      pin,
      snooze,
      archive,
      ...move,
    ],
    [
      jira && {
        id: 'jira',
        label: 'Open in Jira',
        icon: SquareArrowOutUpRight,
        onAction: () => {
          void readLinks()
            .then((links) => {
              if (links.jira.state === 'available') openExternal(links.jira.url);
            })
            .catch(() => undefined);
        },
      },
      ...pulls.map((pull, index) => ({
        id: `pull-request-${index}`,
        label: `Open pull request ${pullLabel(pull, pulls)}`,
        icon: GitPullRequest,
        onAction: () => openExternal(pull.url),
      })),
    ],
    [
      jira && {
        id: 'copy-key',
        label: 'Copy ticket key',
        icon: Copy,
        onAction: () => void copyText(ticket.key),
      },
      jira && copyLinkItem(readLinks),
      ...pulls.flatMap((pull, index): ContextMenuItem[] => [
        {
          id: `copy-pull-number-${index}`,
          label: `Copy ${pullLabel(pull, pulls)} number`,
          icon: Copy,
          onAction: () => void copyText(`#${pull.number}`),
        },
        {
          id: `copy-pull-link-${index}`,
          label: `Copy ${pullLabel(pull, pulls)} link`,
          icon: Link2,
          onAction: () => void copyText(pull.url),
        },
      ]),
    ],
    [
      onRemove && {
        id: 'remove',
        label: removeLabel(ticket),
        icon: Trash2,
        tone: 'danger',
        onAction: onRemove,
      },
    ],
  ];
};
