import type { Dashboard } from '@visor/shared/dashboard';

import { ChatList } from './ChatList';
import { useChatProject } from './hooks';
import { ProjectList } from './projects/ProjectList';

type ChatSidebarListProps = {
  dashboard: Dashboard;
  view: 'chat' | 'projects';
  excluded: ReadonlySet<string>;
  selected: string;
  onSelect: (key: string) => void;
};

export const ChatSidebarList = ({
  dashboard,
  view,
  excluded,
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
      onSelect={onSelect}
    />
  );
};
