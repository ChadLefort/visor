import type { Dashboard } from '@visor/shared/dashboard';

import type { ProjectSplit } from '@/web/orchestration/fold';
import type { RemoteItem } from '@/web/tickets/linked-items';

import { ChatList } from './ChatList';
import { useChatProject } from './hooks';
import { ProjectList } from './projects/ProjectList';

type ChatSidebarListProps = {
  dashboard: Dashboard;
  view: 'chat' | 'projects';
  excluded: ReadonlySet<string>;
  /** Orchestrators from other instances, each shown in the project its runs here work in. */
  splits?: ProjectSplit<RemoteItem>[];
  selected: string;
  onSelect: (key: string) => void;
};

export const ChatSidebarList = ({
  dashboard,
  view,
  excluded,
  splits,
  selected,
  onSelect,
}: ChatSidebarListProps) => {
  const chatProject = useChatProject();

  const activeProject =
    dashboard.chats?.find((chat) => chat.key === selected)?.repository ?? chatProject;

  const chats = (dashboard.chats ?? []).filter((chat) => !excluded.has(chat.key));

  if (view === 'chat')
    return (
      <ChatList
        chats={chats}
        pinned={(dashboard.chats?.length ?? 0) - chats.length}
        selected={selected}
        onSelect={onSelect}
      />
    );

  return (
    <ProjectList
      projects={dashboard.projects ?? []}
      chats={dashboard.chats ?? []}
      selected={selected}
      activeProject={activeProject}
      excluded={excluded}
      splits={splits}
      onSelect={onSelect}
    />
  );
};
