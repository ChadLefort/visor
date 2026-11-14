import { FolderPicker } from '@visor/editor/testing/tree/FolderPicker.tsx';
import { boardCards } from '@visor/shared/tasks/task-board';
import { useState } from 'react';

import { ArtifactViewer } from '@/web/artifacts/ArtifactViewer';
import { ProjectList } from '@/web/chats/projects/ProjectList';
import { DeployView } from '@/web/deploy/DeployView';
import { JiraStack } from '@/web/jira/JiraStack';
import { BoardLane } from '@/web/local-tasks/BoardLane';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import '@/web/local-tasks/assets/board.css';
import '@/web/chats/assets/chat.css';
import '@/web/runs/assets/toolbar.css';

const BoardFixture = () => {
  const [action, setAction] = useState('');

  return (
    <>
      <output>{action}</output>
      <BoardLane
        column="Backlog"
        cards={boardCards(dashboard)}
        dashboard={dashboard}
        pending={false}
        onMove={(input) => setAction(JSON.stringify(input))}
        onEdit={() => {}}
        onSelect={() => {}}
      />
    </>
  );
};

const JiraFixture = () => {
  const [action, setAction] = useState('');

  return (
    <>
      <output>{action}</output>
      <JiraStack
        column={{
          title: 'In Progress',
          lanes: [{ id: '2', name: 'In Progress', column: 'In Progress' }],
        }}
        issues={[
          {
            key: 'PROJ-1',
            summary: 'Fix the menu',
            status: 'In Progress',
            type: 'Task',
            priority: 'Medium',
            updated: '2026-01-01T00:00:00Z',
          },
        ]}
        linked={() => false}
        pending={false}
        onMove={(key, status) => setAction(`${key}:${status}`)}
        onDrag={() => {}}
      />
    </>
  );
};

const FolderFixture = () => {
  const [folder, setFolder] = useState('/repos/site');
  const [folderChanges, setFolderChanges] = useState(0);

  return (
    <>
      <output data-changes={folderChanges}>{folder}</output>
      <FolderPicker
        folders={[
          { name: 'Site', detail: 'Project', path: '/repos/site', terminal: 'site' },
          {
            name: 'PROJ-1',
            detail: 'Worktree',
            path: '/repos/site/.worktrees/PROJ-1',
            terminal: 'worktree',
          },
        ]}
        value={folder}
        onChange={(next) => {
          setFolder(next);
          setFolderChanges(folderChanges + 1);
        }}
      />
    </>
  );
};

const ArtifactFixture = ({ page }: { page: boolean }) => {
  const [version, setVersion] = useState(2);
  const id = page ? 'page' : 'report';

  return (
    <ArtifactViewer
      ticketKey="chat-1"
      artifacts={[
        {
          id,
          title: page ? 'Page' : 'Report',
          kind: page ? 'html' : 'markdown',
          versions: [2, 1],
          updatedAt: '2026-01-01T00:00:00Z',
          bytes: 20,
        },
      ]}
      selected={{ id, version }}
      onSelect={(selection) => setVersion(selection.version ?? 2)}
      onClose={() => {}}
    />
  );
};

type NavigationMenuExamplesProps = { mode: string };

export const NavigationMenuExamples = ({ mode }: NavigationMenuExamplesProps) => {
  if (mode === 'projects')
    return (
      <ProjectList
        projects={[{ name: 'Site', path: '/repos/site' }]}
        chats={[]}
        selected=""
        onSelect={() => {}}
      />
    );

  if (mode === 'board') return <BoardFixture />;

  if (mode === 'jira') return <JiraFixture />;

  if (mode === 'folders') return <FolderFixture />;

  if (mode === 'deploy') return <DeployView />;

  if (mode === 'artifact' || mode === 'artifact-page')
    return <ArtifactFixture page={mode === 'artifact-page'} />;

  return null;
};
