import { viewById } from '@visor/shared/views';

import { useChatProject, useStartNewChat } from '@/web/chats/hooks';
import { projectStyle } from '@/web/chats/projects/project-style';
import { ProjectSwitcher } from '@/web/chats/projects/ProjectSwitcher';

import { FocusToggle } from './FocusToggle';
import { TicketSheet } from './sheet/TicketSheet';
import type { WorkspaceState } from './useWorkspace';
import { DevelopmentOverview, WorkspaceActions } from './WorkspaceStatus';

type TopbarProps = { workspace: WorkspaceState; canLogout: boolean };

export const WorkspaceHeader = ({ workspace, canLogout }: TopbarProps) => {
  const { dashboard, view, selected, select, zen, setZen, ticketsOpen, setTicketsOpen } = workspace;
  const { connection, logout } = workspace;
  const projectPath = useChatProject();
  const startNew = useStartNewChat();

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
        {project ? (
          <ProjectSwitcher
            project={project}
            projects={dashboard.data?.projects ?? []}
            onSwitch={startNew}
          />
        ) : (
          <strong>{viewById(view).title}</strong>
        )}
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
