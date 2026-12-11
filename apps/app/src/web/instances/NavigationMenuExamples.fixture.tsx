import { DirectoryPicker } from '@visor/editor/testing/tree/DirectoryPicker.tsx';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { useState } from 'react';

import { ArtifactViewer } from '~/web/artifacts/ArtifactViewer';
import { ProjectList } from '~/web/chats/projects/ProjectList';
import { DeployView } from '~/web/deploy/DeployView';
import { JiraStack } from '~/web/jira/JiraStack';
import '~/web/chats/assets/chat.css';
import '~/web/runs/assets/toolbar.css';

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

const DirectoryFixture = () => {
  const [directory, setDirectory] = useState('/repos/site');
  const [directoryChanges, setDirectoryChanges] = useState(0);

  return (
    <>
      <output data-changes={directoryChanges}>{directory}</output>
      <DirectoryPicker
        directories={[
          { name: 'Site', detail: 'Project', path: '/repos/site', terminal: 'site' },
          {
            name: 'PROJ-1',
            detail: 'Worktree',
            path: '/repos/site/.worktrees/PROJ-1',
            terminal: 'worktree',
          },
        ]}
        value={directory}
        onChange={(next) => {
          setDirectory(next);
          setDirectoryChanges(directoryChanges + 1);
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
  if (mode === 'projects') {
    return (
      <ProjectList
        dashboard={{ ...dashboard, projects: [{ name: 'Site', path: '/repos/site' }] }}
        selected=""
        onSelect={() => {}}
      />
    );
  }

  if (mode === 'jira') return <JiraFixture />;

  if (mode === 'folders') return <DirectoryFixture />;

  if (mode === 'deploy') return <DeployView />;

  if (mode === 'artifact' || mode === 'artifact-page') {
    return <ArtifactFixture page={mode === 'artifact-page'} />;
  }

  return null;
};
