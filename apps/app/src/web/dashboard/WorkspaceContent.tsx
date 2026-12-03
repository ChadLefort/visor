import { useMatch } from '@tanstack/react-router';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { Empty } from '@visor/ui/feedback/ui';
import { lazy, Suspense } from 'react';

import { useChatProject } from '~/web/chats/hooks';
import { ProjectEditSkeleton } from '~/web/chats/projects/ProjectEditSkeleton';
import { ProjectsHome } from '~/web/chats/projects/ProjectsHome';
import { RunSkeleton } from '~/web/conversation/ConversationSkeleton';
import { chatsWithoutRuns } from '~/web/orchestration/fold';
import { ActiveRun } from '~/web/runs/ActiveRun';
import { NewChat } from '~/web/views/preload';

import type { WorkspaceState } from './useWorkspace';

const EditProject = lazy(() =>
  import('~/web/chats/projects/EditProject').then((module) => ({ default: module.EditProject })),
);

type WorkspaceContentProps = { workspace: WorkspaceState };

const WorkspaceHome = ({ workspace }: WorkspaceContentProps) => {
  const { dashboard, view, select } = workspace;
  const projectPath = useChatProject();
  const editing = Boolean(useMatch({ from: '/_workspace/projects/edit', shouldThrow: false }));
  const registered = dashboard.data?.projects?.find((item) => item.path === projectPath);
  // The sidebar also groups chats by a repository that isn't a project, like a ticket's.
  const grouped = dashboard.data?.chats?.some((chat) => chat.repository === projectPath);

  const project =
    registered ??
    (projectPath && grouped ? { path: projectPath, name: repositoryName(projectPath) } : undefined);

  if (editing) {
    if (!dashboard.data) return <ProjectEditSkeleton path={projectPath} />;

    if (!registered) {
      return <Empty title="Project unavailable">Choose a project from the sidebar.</Empty>;
    }

    return (
      <Suspense fallback={<ProjectEditSkeleton path={projectPath} />}>
        <EditProject key={registered.path} project={registered} />
      </Suspense>
    );
  }

  if (view === 'chat') return <NewChat key="chat" onCreated={select} />;

  if (view === 'projects' && project) {
    return <NewChat key={project.path} project={project} onCreated={select} />;
  }

  // oxlint-disable-next-line visor/comments
  // A project's new chat needs only its directory, so it opens straight away under the directory's name,
  // which is the project's own unless it was renamed.
  if (view === 'projects' && projectPath && dashboard.isPending) {
    return (
      <NewChat
        key={projectPath}
        project={{ path: projectPath, name: repositoryName(projectPath) }}
        onCreated={select}
      />
    );
  }

  if (view === 'projects') {
    return (
      <ProjectsHome
        projects={dashboard.data?.projects}
        chats={chatsWithoutRuns(dashboard.data)}
        onSelect={select}
      />
    );
  }

  return (
    <Empty title="Choose a task">
      Refresh assigned tickets beside Tickets, then select Start. Or start a todo from Todos.
    </Empty>
  );
};

const WorkspaceLoading = ({ workspace: { view, selected, zen } }: WorkspaceContentProps) => {
  if (selected) {
    return <RunSkeleton label={`Opening ${selected}`} chat={view !== 'conversation'} zen={zen} />;
  }

  if (view === 'conversation') {
    return <RunSkeleton label="Opening the newest ticket" chat={false} zen={zen} />;
  }

  return null;
};

export const WorkspaceContent = ({ workspace }: WorkspaceContentProps) => {
  const { dashboard, view, selected, select, zen, setZen, ticketsOpen, setTicketsOpen } = workspace;
  const projectPath = useChatProject();

  if (view === 'chat' && !selected && !projectPath) {
    return <NewChat key="chat" onCreated={select} />;
  }

  if (dashboard.isPending && (selected || view !== 'projects')) {
    return <WorkspaceLoading workspace={workspace} />;
  }

  if (dashboard.error && !dashboard.data) return null;

  if (!selected) return <WorkspaceHome workspace={workspace} />;

  return (
    <ActiveRun
      key={selected}
      ticketKey={selected}
      dashboard={dashboard.data}
      onSelect={select}
      zen={zen}
      onZenChange={setZen}
      ticketsOpen={ticketsOpen}
      onTicketsOpenChange={setTicketsOpen}
      onLocalTaskDeleted={workspace.onLocalTaskDeleted}
      paused={workspace.paused}
    />
  );
};
