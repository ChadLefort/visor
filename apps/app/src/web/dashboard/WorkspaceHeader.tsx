import { viewById } from '@visor/shared/navigation/views';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { ChevronDown, PanelTop } from 'lucide-react';

import { useChatProject, useStartNewChat } from '~/web/chats/hooks';
import { projectStyle } from '~/web/chats/projects/project-style';
import { ProjectSwitcher } from '~/web/chats/projects/ProjectSwitcher';
import { PaneTabs } from '~/web/panes/window/load-stage';
import { useTabbed, useTiled } from '~/web/panes/window/pane-window';
import { useElementSize } from '~/web/shared/layout/useElementSize';
import { useProjectMenuShape, useRememberProjectMenu } from '~/web/shell/sidebar-shape';
import { usePaneJump } from '~/web/vim/usePaneJump';

import { FocusToggle } from './FocusToggle';
import { TicketSheet } from './sheet/TicketSheet';
import type { WorkspaceState } from './useWorkspace';
import { WorkspaceActions } from './WorkspaceStatus';

const PAGE_BAR_WIDTH = 860;

type TopbarProps = {
  workspace: WorkspaceState;
  canLogout: boolean;
  onPageBar: (slot: HTMLElement | null) => void;
  onPageTitle: (slot: HTMLElement | null) => void;
};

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
  named: boolean;
  view: WorkspaceState['view'];
  project: Project | undefined;
  projects: Project[];
  pendingPath: string | undefined;
};

const TopbarTitle = ({ named, view, project, projects, pendingPath }: TopbarTitleProps) => {
  const startNew = useStartNewChat();

  useRememberProjectMenu(project ? projects.length > 1 : undefined);

  if (project) return <ProjectSwitcher project={project} projects={projects} onSwitch={startNew} />;

  if (pendingPath) return <ProjectSwitcherSkeleton path={pendingPath} />;

  return named && <strong>{viewById(view).title}</strong>;
};

const usePageBarSpace = () => {
  const tabbed = useTabbed();
  const tiled = useTiled();
  const [{ width }, header] = useElementSize<HTMLElement>();

  const single = !tabbed && !tiled;

  return { header, single, holdsPageBar: single && width >= PAGE_BAR_WIDTH };
};

const useHeaderProject = ({ dashboard, view, selected }: WorkspaceState) => {
  const projectPath = useChatProject();

  const repository =
    dashboard.data?.chats?.find((chat) => chat.key === selected)?.repository ?? projectPath;

  const project =
    view === 'work'
      ? dashboard.data?.projects?.find((item) => item.path === repository)
      : undefined;

  return { project, projectPath };
};

type BreadcrumbsProps = Pick<TopbarProps, 'workspace' | 'onPageTitle'> &
  ReturnType<typeof useHeaderProject> & { single: boolean; holdsPageBar: boolean };

const Breadcrumbs = ({
  workspace,
  onPageTitle,
  project,
  projectPath,
  single,
  holdsPageBar,
}: BreadcrumbsProps) => {
  const { dashboard, view, selected, select, zen, ticketsOpen, setTicketsOpen } = workspace;
  const tabbed = useTabbed();
  const isMobile = useIsMobile();

  return (
    <div className="breadcrumbs">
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
      {tabbed ? (
        <PaneTabs />
      ) : (
        <TopbarTitle
          named={!holdsPageBar && (isMobile || !selected)}
          view={view}
          project={project}
          projects={dashboard.data?.projects ?? []}
          pendingPath={view === 'work' && dashboard.isPending ? projectPath : undefined}
        />
      )}
      {single && !zen && !isMobile && <div ref={onPageTitle} className="topbar-title" />}
    </div>
  );
};

export const WorkspaceHeader = ({ workspace, canLogout, onPageBar, onPageTitle }: TopbarProps) => {
  const { dashboard, zen, setZen, logout } = workspace;
  const { header, single, holdsPageBar } = usePageBarSpace();
  const { project, projectPath } = useHeaderProject(workspace);

  const jump = usePaneJump({ leader: 'leader.go-top-bar', icon: PanelTop });

  return (
    <header
      ref={header}
      className="topbar"
      style={project && projectStyle(project)}
      data-project-colored={Boolean(project?.color && project.color !== 'default') || undefined}
      data-topbar
      {...jump}
    >
      <Breadcrumbs
        workspace={workspace}
        onPageTitle={onPageTitle}
        project={project}
        projectPath={projectPath}
        single={single}
        holdsPageBar={holdsPageBar}
      />
      {holdsPageBar && <div ref={onPageBar} className="topbar-page" />}
      <WorkspaceActions dashboard={dashboard.data} canLogout={canLogout} logout={logout}>
        {zen && <FocusToggle zen onChange={setZen} />}
      </WorkspaceActions>
    </header>
  );
};
