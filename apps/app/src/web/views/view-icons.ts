import type { ViewId } from '@visor/shared/navigation/views';
import { GithubIcon, JiraIcon } from '@visor/ui/marks/BrandIcons';
import {
  Bot,
  CalendarDays,
  FolderCode,
  FolderGit2,
  Gauge,
  LayoutDashboard,
  ListTodo,
  MessagesSquare,
  Server,
} from 'lucide-react';

export const VIEW_ICONS = {
  chat: MessagesSquare,
  projects: FolderGit2,
  conversation: LayoutDashboard,
  todos: ListTodo,
  calendar: CalendarDays,
  code: FolderCode,
  github: GithubIcon,
  jira: JiraIcon,
  bot: Bot,
  servers: Server,
  usage: Gauge,
} satisfies Record<ViewId, unknown>;
