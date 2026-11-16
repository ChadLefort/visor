import { useMatch } from '@tanstack/react-router';
import { Empty } from '@visor/ui/ui';
import { lazy, Suspense } from 'react';

import { useChatProject } from '@/web/chats/hooks';
import { ProjectEditSkeleton } from '@/web/chats/projects/ProjectEditSkeleton';
import { ProjectsHome } from '@/web/chats/projects/ProjectsHome';
import { RunSkeleton } from '@/web/conversation/ConversationSkeleton';
import { BoardSkeleton } from '@/web/local-tasks/BoardSkeleton';
import { chatsWithoutRuns } from '@/web/orchestration/fold';
import { repositoryName } from '@/web/repositories/RepositoryPicker';
import { ActiveRun } from '@/web/runs/ActiveRun';
import { NewChat } from '@/web/views/preload';

import type { WorkspaceState } from './useWorkspace';

const EditProject = lazy(() =>
  import('@/web/chats/projects/EditProject').then((module) => ({ default: module.EditProject })),
);

// The Board and its editors load on first visit, keeping the main bundle under budget.
const Board = lazy(() =>
  import('@/web/local-tasks/Board').then((module) => ({ default: module.Board })),
);

type WorkspaceContentProps = { workspace: WorkspaceState };

// Nothing is open yet: a new chat, the projects, or a nudge to pick a task.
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

    if (!registered)
      return <Empty title="Project unavailable">Choose a project from the sidebar.</Empty>;

    return (
      <Suspense fallback={<ProjectEditSkeleton path={projectPath} />}>
        <EditProject key={registered.path} project={registered} />
      </Suspense>
    );
  }

  if (view === 'chat') return <NewChat key="chat" onCreated={select} />;

  if (view === 'projects' && project)
    return <NewChat key={project.path} project={project} onCreated={select} />;

  // A project's new chat needs only its folder, so it opens straight away under the folder's name,
  // which is the project's own unless it was renamed.
  if (view === 'projects' && projectPath && dashboard.isPending)
    return (
      <NewChat
        key={projectPath}
        project={{ path: projectPath, name: repositoryName(projectPath) }}
        onCreated={select}
      />
    );

  if (view === 'projects')
    return (
      <ProjectsHome
        projects={dashboard.data?.projects}
        chats={chatsWithoutRuns(dashboard.data)}
        onSelect={select}
      />
    );

  return (
    <Empty title="Choose a task">
      Refresh assigned tickets beside Tickets, then select Start. Or add a local item on the Board.
    </Empty>
  );
};

// The page on its way while the dashboard loads.
const WorkspaceLoading = ({ workspace: { view, selected, zen } }: WorkspaceContentProps) => {
  if (selected)
    return <RunSkeleton label={`Opening ${selected}`} chat={view !== 'conversation'} zen={zen} />;

  if (view === 'board') return <BoardSkeleton />;

  // Development opens the newest ticket, so it's that run on its way.
  if (view === 'conversation')
    return <RunSkeleton label="Opening the newest ticket" chat={false} zen={zen} />;

  return null;
};

export const WorkspaceContent = ({ workspace }: WorkspaceContentProps) => {
  const { dashboard, view, selected, select, zen, setZen, ticketsOpen, setTicketsOpen } = workspace;
  const projectPath = useChatProject();

  // A new chat needs nothing from the dashboard, so it opens straight away.
  if (view === 'chat' && !selected && !projectPath)
    return <NewChat key="chat" onCreated={select} />;

  // Projects draws its own while it loads.
  if (dashboard.isPending && (selected || view !== 'projects'))
    return <WorkspaceLoading workspace={workspace} />;

  if (dashboard.error && !dashboard.data) return null;

  if (view === 'board' && dashboard.data)
    return (
      <Suspense fallback={<BoardSkeleton />}>
        <Board
          dashboard={dashboard.data}
          onSelect={select}
          onDeleted={workspace.onLocalTaskDeleted}
        />
      </Suspense>
    );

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
