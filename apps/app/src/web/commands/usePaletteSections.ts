import { useNavigate } from '@tanstack/react-router';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { chordLabel, instanceSwitchChord } from '@visor/shared/navigation/keybindings';
import { paletteViews, viewById } from '@visor/shared/navigation/views';
import type { View, ViewId } from '@visor/shared/navigation/views';
import {
  archivedGroups,
  conversationDetail,
  projectEntry,
} from '@visor/shared/palette/palette-entries';
import { runCommand, useRegisteredCommands } from '@visor/ui/commands/registry';
import { isMac, keyLabel, useKeybindings } from '@visor/ui/keys/keymap';
import { toast } from '@visor/ui/toasts/toast';
import {
  FolderGit2,
  MessageSquare,
  Server,
  Settings,
  SquarePen,
  Ticket as TicketIcon,
} from 'lucide-react';

import { useArchivedMatches } from '~/web/archive/archive';
import { useStartNewChat } from '~/web/chats/hooks';
import { useDashboard } from '~/web/data/dashboard';
import { switchInstance, useCachedInstances } from '~/web/instances/useInstances';
import type { InstanceChoice } from '~/web/instances/useInstances';
import { useDashboardView, useSelectedTicket } from '~/web/router/workspace-state';
import { useViews } from '~/web/views/useViews';
import { VIEW_ICONS } from '~/web/views/view-icons';
import { SHOW_KEYS } from '~/web/vim/command-ids';

import { useSearchSections } from './useSearchSections';
import type { Entry, PaletteCategory, Section } from './useSearchSections';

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
};

const itemSections = (
  dashboard: Dashboard | undefined,
  { select, startNew, recent }: ItemSectionsOptions,
): [Section, Section, Section] => {
  const chats = (dashboard?.chats ?? []).toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return [
    {
      id: 'chats',
      title: recent ? 'Recent chats' : 'Chats',
      category: 'chats',
      entries: (recent ? chats.slice(0, 3) : chats).map((chat) => ({
        id: `chat:${chat.key}`,
        label: chat.summary,
        detail: conversationDetail(chat),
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
        detail: conversationDetail(ticket),
        icon: TicketIcon,
        run: () => select(ticket.key),
      })),
    },
    {
      id: 'projects',
      title: 'Projects',
      category: 'projects',
      entries: (dashboard?.projects ?? []).map((project) => ({
        ...projectEntry(project),
        icon: FolderGit2,
        run: () => startNew(project.path),
      })),
    },
  ];
};

const archivedSections = (items: readonly Ticket[], select: (key: string) => void): Section[] =>
  archivedGroups(items).map(({ category, title, entries }) => ({
    id: `archived-${category}`,
    title,
    category,
    entries: entries.map(({ item, ...entry }) => ({
      ...entry,
      icon: isChat(item) ? MessageSquare : TicketIcon,
      found: true,
      run: () => select(item.key),
    })),
  }));

const instanceShortcut = (index: number) => {
  const mac = isMac();
  const chord = instanceSwitchChord(index, mac);

  return chord ? chordLabel(chord, mac) : undefined;
};

const instanceSection = (
  listed: readonly InstanceChoice[],
  status: Record<string, boolean> | undefined,
): Section => ({
  id: 'instances',
  title: 'Instances',
  category: 'actions',
  entries:
    listed.length < 2
      ? []
      : listed.flatMap((instance, index) => {
          if (instance.current) return [];

          const offline = !instance.local && status?.[instance.url] === false;

          return [
            {
              id: `instance:${instance.url}`,
              label: instance.name,
              detail: offline ? 'Offline' : instance.local ? 'This system' : 'Instance',
              icon: Server,
              instance,
              shortcut: instanceShortcut(index),
              run: () => {
                void switchInstance(instance.url, undefined, instance.name)
                  .catch(() => false)
                  .then((answered) => {
                    if (!answered) toast.warning(`${instance.name} isn't answering.`);
                  });
              },
            },
          ];
        }),
});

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
  const { listed, status } = useCachedInstances();

  const [chats, tickets, projects] = itemSections(dashboard, { select, startNew, recent });

  const search = useSearchSections(category, query, services);
  const archived = archivedSections(useArchivedMatches({ q: query }).data ?? [], select);
  const instances = instanceSection(listed, status);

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
    ...(instances.entries.length ? [instances] : []),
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
