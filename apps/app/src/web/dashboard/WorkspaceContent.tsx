import { useMatch } from '@tanstack/react-router';
import { Empty } from '@visor/ui/ui';
import { lazy, Suspense } from 'react';

import { useChatProject } from '@/web/chats/hooks';
import { ProjectsHome } from '@/web/chats/projects/ProjectsHome';
import { RunSkeleton } from '@/web/conversation/ConversationSkeleton';
import { BoardSkeleton } from '@/web/local-tasks/BoardSkeleton';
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
    if (!dashboard.data) return null;

    if (!registered)
      return <Empty title="Project unavailable">Choose a project from the sidebar.</Empty>;

    return (
      <Suspense fallback={null}>
        <EditProject key={registered.path} project={registered} />
      </Suspense>
    );
  }

  if (view === 'chat') return <NewChat key="chat" onCreated={select} />;

  if (view === 'projects' && project)
    return <NewChat key={project.path} project={project} onCreated={select} />;

  if (view === 'projects')
    return (
      <ProjectsHome
        projects={dashboard.data?.projects}
        chats={dashboard.data?.chats ?? []}
        onSelect={select}
      />
    );

  return (
    <Empty title="Choose a task">
      Refresh assigned tickets beside Tickets, then select Start. Or add a local item on the Board.
    </Empty>
  );
};

export const WorkspaceContent = ({ workspace }: WorkspaceContentProps) => {
  const { dashboard, view, selected, select, zen, setZen, ticketsOpen, setTicketsOpen } = workspace;
  const projectPath = useChatProject();

  // A new chat needs nothing from the dashboard, so it opens straight away.
  if (view === 'chat' && !selected && !projectPath)
    return <NewChat key="chat" onCreated={select} />;

  if (dashboard.isPending && selected)
    return <RunSkeleton label={`Opening ${selected}`} chat={view !== 'conversation'} zen={zen} />;

  if (dashboard.isPending && view === 'board') return <BoardSkeleton />;

  if (dashboard.isPending && view !== 'projects') return null;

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
