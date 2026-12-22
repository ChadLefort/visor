import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { sharedViews } from '@visor/cli-shared/app/views';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';

const Screen = ({ name, onBack }: { name: string; onBack: () => void }) => {
  useViewKeyboard((event) => {
    if (event.name === 'escape') onBack();
  });

  return <text>{name}</text>;
};

export const screensFixture: AppDefinition = {
  sections: [],
  views: {
    ...sharedViews,
    'github-pr-detail': {
      render: ({ repo, prNumber }, { back }) => (
        <Screen name={`Screen of ${repo}#${prNumber}`} onBack={back} />
      ),
    },
    'github-log-viewer': {
      render: ({ repo, jobName }, { back }) => (
        <Screen name={`Log of ${jobName} in ${repo}`} onBack={back} />
      ),
    },
  },
  worktree: { label: 'Worktree' },
};

export const withJira: AppDefinition = {
  ...screensFixture,
  jira: {
    issues: async () => ({ ok: true, data: [] }),
    view: (key) => ({ name: 'github-log-viewer', repo: 'Jira', jobId: 1, jobName: key }),
    board: { name: 'Portals', projectKeys: ['PROJ'], columns: [], stages: {} },
  },
};
