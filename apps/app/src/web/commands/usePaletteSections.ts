import { useNavigate } from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/dashboard';
import { isChat, type Ticket } from '@visor/shared/types';
import { paletteViews, type View, viewById, type ViewId } from '@visor/shared/views';
import { runCommand, useRegisteredCommands } from '@visor/ui/commands/registry';
import { keyLabel, useKeybindings } from '@visor/ui/keys/keymap';
import { FolderGit2, MessageSquare, Settings, SquarePen, Ticket as TicketIcon } from 'lucide-react';

import { useArchivedMatches } from '@/web/archive/archive';
import { useStartNewChat } from '@/web/chats/hooks';
import { useDashboard } from '@/web/data/dashboard';
import { useDashboardView, useSelectedTicket } from '@/web/router/workspace-state';
import { useViews } from '@/web/views/useViews';
import { VIEW_ICONS } from '@/web/views/view-icons';
import { SHOW_KEYS } from '@/web/vim/command-ids';

import {
  type Entry,
  type PaletteCategory,
  type Section,
  useSearchSections,
} from './useSearchSections';

const goToEntries = (
  views: readonly View[],
  setView: (view: ViewId) => void,
  openSettings: () => void,
): Entry[] => [
  ...views.map(({ id, title }) => ({
    id: `view-${id}`,
    label: title,
    icon: VIEW_ICONS[id],
    run: () => setView(id),
  })),
  { id: 'settings', label: 'Settings', icon: Settings, run: openSettings },
];

type ItemSectionsOptions = {
  select: (key: string) => void;
  startNew: (project: string) => void;
  recent: boolean;
  /** Chats in a repository and new ones in a project open under Projects, so they go with it. */
  inProjects: boolean;
};

const itemSections = (
  dashboard: Dashboard | undefined,
  { select, startNew, recent, inProjects }: ItemSectionsOptions,
): [Section, Section, Section] => {
  const chats = (dashboard?.chats ?? [])
    .filter((chat) => inProjects || !chat.repository)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return [
    {
      id: 'chats',
      title: recent ? 'Recent chats' : 'Chats',
      category: 'chats',
      entries: (recent ? chats.slice(0, 3) : chats).map((chat) => ({
        id: `chat:${chat.key}`,
        label: chat.summary,
        detail: chat.repository?.split('/').at(-1) ?? 'Chat',
        icon: MessageSquare,
        run: () => select(chat.key),
      })),
    },
    {
      id: 'tickets',
      title: 'Tickets',
      category: 'tickets',
      entries: (dashboard?.tickets ?? []).map((ticket) => ({
        id: `ticket:${ticket.key}`,
        label: ticket.summary,
        detail: ticket.key,
        icon: TicketIcon,
        run: () => select(ticket.key),
      })),
    },
    {
      id: 'projects',
      title: 'Projects',
      category: 'projects',
      entries: (inProjects ? (dashboard?.projects ?? []) : []).map((project) => ({
        id: `project:${project.path}`,
        // Picking one starts a chat there, so it says so rather than reading like a page to open.
        label: `New chat in ${project.name}`,
        detail: 'Project',
        icon: FolderGit2,
        run: () => startNew(project.path),
      })),
    },
  ];
};

// Archived chats and tickets, which the backend finds once something is typed.
const archivedSections = (items: readonly Ticket[], select: (key: string) => void): Section[] =>
  (['chats', 'tickets'] as const).map((category) => ({
    id: `archived-${category}`,
    title: category === 'chats' ? 'Archived chats' : 'Archived tickets',
    category,
    entries: items
      .filter((item) => isChat(item) === (category === 'chats'))
      .map((item) => ({
        id: `archived:${item.key}`,
        label: item.summary,
        detail: isChat(item) ? (item.repository?.split('/').at(-1) ?? 'Chat') : item.key,
        icon: isChat(item) ? MessageSquare : TicketIcon,
        found: true,
        run: () => select(item.key),
      })),
  }));

export const usePaletteSections = (category: PaletteCategory, query: string) => {
  const dashboard = useDashboard().data;
  const commands = useRegisteredCommands();

  useKeybindings();

  const navigate = useNavigate();
  const [, setView] = useDashboardView();
  const [, select] = useSelectedTicket();
  const startNew = useStartNewChat();
  const recent = category === 'all' && !query.trim();
  const { shown } = useViews();
  const services = { jira: shown(viewById('jira')), github: shown(viewById('github')) };

  const inProjects = shown(viewById('projects'));

  const [chats, tickets, projects] = itemSections(dashboard, {
    select,
    startNew,
    recent,
    inProjects,
  });

  const search = useSearchSections(category, query, services);
  const archived = archivedSections(useArchivedMatches({ q: query }).data ?? [], select);

  const actions: Section[] = [
    {
      id: 'actions',
      title: 'Actions',
      category: 'actions',
      entries: [
        { id: 'new-chat', label: 'New chat', icon: SquarePen, run: () => setView('chat') },
        ...commands
          .filter((command) => command.keys !== 'app.palette' && command.palette !== false)
          .map((command) => ({
            ...command,
            shortcut: command.id === SHOW_KEYS ? keyLabel('leader.keys') : undefined,
            ...(command.keys && { shortcut: keyLabel(command.keys) }),
            run: () => runCommand(command.id),
          })),
      ],
    },
    {
      id: 'go',
      title: 'Go to',
      category: 'actions',
      entries: goToEntries(paletteViews(shown), setView, () => void navigate({ to: '/settings' })),
    },
  ];

  // Typing looks for a conversation first; with nothing typed, what can be done comes sooner. Jira
  // and GitHub answer last, so they go below and the rows above don't move when they arrive.
  const sections = query.trim()
    ? [chats, tickets, ...archived, projects, ...actions, ...search.sections]
    : [chats, ...actions, tickets, projects];

  return {
    sections: sections.filter(
      (section) =>
        section.entries.length > 0 && (category === 'all' || section.category === category),
    ),
    services,
    searching: search.searching,
    short: search.short,
  };
};
