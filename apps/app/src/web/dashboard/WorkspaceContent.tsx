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

import type { Page } from './usePage';

const EditProject = lazy(() =>
  import('~/web/chats/projects/EditProject').then((module) => ({ default: module.EditProject })),
);

const ProjectsHome = lazy(() =>
  import('~/web/chats/projects/ProjectsHome').then((module) => ({ default: module.ProjectsHome })),
);

const WorkspaceHome = ({ page }: { page: Page }) => {
  const { dashboard, view, select } = page;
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

const WorkspaceLoading = ({ page: { view, selected, zen } }: { page: Page }) => {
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

export type TicketsSheet = { open: boolean; setOpen: (open: boolean) => void };

type WorkspaceContentProps = { page: Page; tickets: TicketsSheet };

export const WorkspaceContent = ({ page, tickets }: WorkspaceContentProps) => {
  const { dashboard, view, selected, select, zen, setZen } = page;
  const projectPath = useChatProject();

  if (view === 'chat' && !selected && !projectPath) {
    return <NewChat key="chat" onCreated={select} />;
  }

  if (dashboard.isPending && (selected || view !== 'work' || !projectPath)) {
    return <WorkspaceLoading page={page} />;
  }

  if (dashboard.error && !dashboard.data) return null;

  if (!selected) return <WorkspaceHome page={page} />;

  return (
    <ActiveRun
      key={selected}
      ticketKey={selected}
      dashboard={dashboard.data}
      onSelect={select}
      zen={zen}
      onZenChange={setZen}
      ticketsOpen={tickets.open}
      onTicketsOpenChange={tickets.setOpen}
      onLocalTaskDeleted={page.onLocalTaskDeleted}
      paused={page.paused}
    />
  );
};
