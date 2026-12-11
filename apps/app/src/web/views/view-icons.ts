import type { ViewId } from '@visor/shared/navigation/views';
import { GithubIcon, JiraIcon } from '@visor/ui/marks/BrandIcons';
import {
  Bot,
  CalendarDays,
  FolderCode,
  FolderGit2,
  Gauge,
  ListTodo,
  MessagesSquare,
  Server,
} from 'lucide-react';

export const VIEW_ICONS = {
  chat: MessagesSquare,
  work: FolderGit2,
  todos: ListTodo,
  calendar: CalendarDays,
  code: FolderCode,
  github: GithubIcon,
  jira: JiraIcon,
  bot: Bot,
  servers: Server,
  usage: Gauge,
} satisfies Record<ViewId, unknown>;
