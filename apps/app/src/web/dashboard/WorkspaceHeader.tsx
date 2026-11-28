import type { Project } from '@visor/shared/types';
import { viewById } from '@visor/shared/views';
import { Bone } from '@visor/ui/Skeleton';
import { ChevronDown, PanelTop } from 'lucide-react';

import { useChatProject, useStartNewChat } from '~/web/chats/hooks';
import { projectStyle } from '~/web/chats/projects/project-style';
import { ProjectSwitcher } from '~/web/chats/projects/ProjectSwitcher';
import { repositoryName } from '~/web/repositories/RepositoryPicker';
import { useProjectMenuShape, useRememberProjectMenu } from '~/web/shell/sidebar-shape';
import { usePaneJump } from '~/web/vim/usePaneJump';

import { FocusToggle } from './FocusToggle';
import { TicketSheet } from './sheet/TicketSheet';
import type { WorkspaceState } from './useWorkspace';
import { DevelopmentOverview, WorkspaceActions } from './WorkspaceStatus';

type TopbarProps = { workspace: WorkspaceState; canLogout: boolean };

/**
 * The project switcher before the dashboard names the project: a bone as wide as the folder's name,
 * which is the project's own unless it was renamed, in a menu button when it last opened one, so
 * the chips beside it stay where they land.
 */
const ProjectSwitcherSkeleton = ({ path }: { path: string }) => {
  const menu = useProjectMenuShape();

  const name = (
    <>
      <Bone width={16} height={16} className="bone-icon" />
      <strong className="bone topbar-project-bone">{repositoryName(path)}</strong>
    </>
  );

  if (!menu) return name;

  return (
    <span className="topbar-project" aria-hidden="true">
      {name}
      <ChevronDown size={14} />
    </span>
  );
};

type TopbarTitleProps = {
  view: WorkspaceState['view'];
  project: Project | undefined;
  projects: Project[];
  /** The project folder the page is for while the dashboard that names it is still coming. */
  pendingPath: string | undefined;
};

const TopbarTitle = ({ view, project, projects, pendingPath }: TopbarTitleProps) => {
  const startNew = useStartNewChat();

  useRememberProjectMenu(project ? projects.length > 1 : undefined);

  if (project) return <ProjectSwitcher project={project} projects={projects} onSwitch={startNew} />;

  if (pendingPath) return <ProjectSwitcherSkeleton path={pendingPath} />;

  return <strong>{viewById(view).title}</strong>;
};

export const WorkspaceHeader = ({ workspace, canLogout }: TopbarProps) => {
  const { dashboard, view, selected, select, zen, setZen, ticketsOpen, setTicketsOpen } = workspace;
  const { connection, logout } = workspace;
  const projectPath = useChatProject();

  const jump = usePaneJump({ leader: 'leader.go-top-bar', icon: PanelTop });

  const repository =
    dashboard.data?.chats?.find((chat) => chat.key === selected)?.repository ?? projectPath;

  const project =
    view === 'projects'
      ? dashboard.data?.projects?.find((item) => item.path === repository)
      : undefined;

  return (
    <header
      className="topbar"
      style={project && projectStyle(project)}
      data-project-colored={Boolean(project?.color && project.color !== 'default') || undefined}
      data-topbar
      {...jump}
    >
      <div className="breadcrumbs">
        {/* Code hides the top bar and puts the sheet in its own toolbar instead. */}
        {view !== 'code' && (
          <TicketSheet
            dashboard={dashboard.data}
            selected={selected}
            onSelect={select}
            zen={zen}
            isOpen={selected ? undefined : ticketsOpen}
            onOpenChange={setTicketsOpen}
          />
        )}
        <TopbarTitle
          view={view}
          project={project}
          projects={dashboard.data?.projects ?? []}
          pendingPath={view === 'projects' && dashboard.isPending ? projectPath : undefined}
        />
      </div>
      <div className="desktop-development-overview">
        <DevelopmentOverview dashboard={dashboard.data} />
      </div>
      <WorkspaceActions
        connection={connection}
        dashboard={dashboard.data}
        canLogout={canLogout}
        logout={logout}
      >
        {zen && <FocusToggle zen onChange={setZen} />}
      </WorkspaceActions>
    </header>
  );
};
