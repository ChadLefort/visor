import { useMatch } from '@tanstack/react-router';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { projectSection } from '@visor/shared/sections/sections';
import { Empty } from '@visor/ui/feedback/ui';
import { lazy, Suspense } from 'react';

import { useChatProject } from '~/web/chats/hooks';
import { ProjectEditSkeleton } from '~/web/chats/projects/ProjectEditSkeleton';
import { RunSkeleton } from '~/web/conversation/ConversationSkeleton';
import { isChatKey } from '~/web/router/workspace-state';
import { ActiveRun, NewChat } from '~/web/views/preload';

import type { WorkspaceState } from './useWorkspace';

const EditProject = lazy(() =>
  import('~/web/chats/projects/EditProject').then((module) => ({ default: module.EditProject })),
);

const ProjectsHome = lazy(() =>
  import('~/web/chats/projects/ProjectsHome').then((module) => ({ default: module.ProjectsHome })),
);

type WorkspaceContentProps = { workspace: WorkspaceState };

const WorkspaceHome = ({ workspace }: WorkspaceContentProps) => {
  const { dashboard, view, select } = workspace;
  const projectPath = useChatProject();
  const editing = Boolean(useMatch({ from: '/_workspace/work/edit', shouldThrow: false }));
  const registered = dashboard.data?.projects?.find((item) => item.path === projectPath);

  // The sidebar also groups chats by a repository that isn't a project, like a ticket's.
  const grouped =
    projectPath && dashboard.data?.sections?.some(({ id }) => id === projectSection(projectPath));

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

  if (view === 'work' && project) {
    return <NewChat key={project.path} project={project} onCreated={select} />;
  }

  if (view === 'work' && projectPath && dashboard.isPending) {
    return (
      <NewChat
        key={projectPath}
        project={{ path: projectPath, name: repositoryName(projectPath) }}
        onCreated={select}
      />
    );
  }

  return dashboard.data && <ProjectsHome dashboard={dashboard.data} onSelect={select} />;
};

const WorkspaceLoading = ({ workspace: { view, selected, zen } }: WorkspaceContentProps) => {
  if (selected) {
    return (
      <RunSkeleton label={`Opening ${selected}`} chat={isChatKey(undefined, selected)} zen={zen} />
    );
  }

  if (view === 'work') {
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

  if (dashboard.isPending && (selected || view !== 'work' || !projectPath)) {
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
