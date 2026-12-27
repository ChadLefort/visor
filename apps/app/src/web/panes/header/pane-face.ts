import { useQuery } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { viewById } from '@visor/shared/navigation/views';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { RexStatus } from '@visor/shared/rex/rex';
import { rexSessionName, rexWindowName, rexWindowStatus } from '@visor/shared/rex/rex-layout';
import type { IconComponent } from '@visor/ui/marks/BrandIcons';
import {
  CirclePlay,
  GitPullRequest,
  MessageSquare,
  Plus,
  SquarePen,
  SquareTerminal,
} from 'lucide-react';

import { useConversationRow } from '~/web/archive/archive';
import { rowKey } from '~/web/conversation-list/row-key';
import { useDashboard } from '~/web/data/dashboard';
import { rexSessionsOptions, rexWindowAt } from '~/web/rex/sessions/sessions';
import { DashboardSearchSchema, viewFromPath } from '~/web/router/search';
import { serverOptions } from '~/web/servers/queries';
import { ServersSearchSchema } from '~/web/servers/range-search';
import { VIEW_ICONS } from '~/web/views/view-icons';

import { conversationAt } from '../stage/split-state';
import type { PaneContent } from '../window/pane-window';

type PaneFace = {
  icon: IconComponent;
  title: string;
  detail?: string;
  status?: RexStatus;
  back: boolean;
};

type Name = Omit<PaneFace, 'back'>;

const useAddress = (content: PaneContent | undefined) =>
  useRouterState({
    router: content?.kind === 'page' ? content.router : undefined,
    select: ({ location }) => ({
      path: location.pathname,
      project: DashboardSearchSchema.parse(location.search).project,
      range: ServersSearchSchema.parse(location.search).range ?? '1h',
      back: location.state.__TSR_index > 0,
    }),
  });

type Address = ReturnType<typeof useAddress>;

const useConversationName = ({ path, project }: Address): Name | undefined => {
  const dashboard = useDashboard().data;
  const key = conversationAt(dashboard, path, project);
  const row = useConversationRow(dashboard, key);

  if (key) {
    const repository = row?.repository && repositoryName(row.repository);

    return {
      icon: MessageSquare,
      title: row?.summary.split('\n')[0] || key,
      detail: rowKey(key) ?? repository,
    };
  }

  if (path !== '/chat' && !(path === '/work' && project)) return undefined;

  return project
    ? { icon: SquarePen, title: repositoryName(project), detail: 'New chat' }
    : { icon: SquarePen, title: 'New chat' };
};

const useServerName = ({ path, range }: Address): Name | undefined => {
  const [, section, id = ''] = path.split('/');
  const shown = section === 'servers' && id !== '';
  const { data } = useQuery({ ...serverOptions(id, range), enabled: shown });

  return shown && data ? { icon: VIEW_ICONS.servers, title: data.system.name } : undefined;
};

const linkedName = (path: string): Name | undefined => {
  const [, section, first, repository, kind, number] = path.split('/').map(decodeURIComponent);

  if (section === 'jira' && first) return { icon: VIEW_ICONS.jira, title: first };

  if (section !== 'github' || !repository || !number) return undefined;

  return kind === 'pull'
    ? { icon: GitPullRequest, title: `${repository} #${number}` }
    : { icon: CirclePlay, title: repository, detail: `Run #${path.split('/').at(-1)}` };
};

const useRexName = (content: PaneContent | undefined): Name | undefined => {
  const at = content?.kind === 'rex' ? content : undefined;
  const { data } = useQuery({ ...rexSessionsOptions, enabled: at !== undefined });
  const found = at && rexWindowAt(data, at);

  if (!found) return at && { icon: SquareTerminal, title: 'Rex' };

  const { session, window, number } = found;

  return {
    icon: SquareTerminal,
    title: `${rexSessionName(session)} › ${rexWindowName(window, number)}`,
    detail: 'Rex',
    status: rexWindowStatus(window),
  };
};

const contentName = (content: PaneContent | undefined): Name | undefined => {
  if (content?.kind === 'empty') return { icon: Plus, title: 'New pane' };

  return content?.kind === 'terminal'
    ? { icon: SquareTerminal, title: 'Terminal', detail: repositoryName(content.folder) }
    : undefined;
};

const viewName = (path: string): Name => {
  const view = viewFromPath(path);

  return linkedName(path) ?? { icon: VIEW_ICONS[view], title: viewById(view).title };
};

export const usePaneFace = (content: PaneContent | undefined): PaneFace => {
  const address = useAddress(content);
  const conversation = useConversationName(address);
  const server = useServerName(address);
  const rex = useRexName(content);
  const fixed = rex ?? contentName(content);

  if (fixed) return { ...fixed, back: false };

  return { ...(conversation ?? server ?? viewName(address.path)), back: address.back };
};
