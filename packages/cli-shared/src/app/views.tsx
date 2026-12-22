import { Page } from '@visor/cli-shared/page/Page';
import { providerColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { AiUsage } from '@visor/cli-shared/views/ai-usage/AiUsage';
import { GithubLogViewer } from '@visor/cli-shared/views/github/GithubLogViewer';
import { GithubPage } from '@visor/cli-shared/views/github/GithubPage';
import { PullPane } from '@visor/cli-shared/views/github/pull/PullPane';
import { ToolsPage } from '@visor/cli-shared/views/tools/ToolsPage';
import { WorktreesPage } from '@visor/cli-shared/views/worktrees/WorktreesPage';

import { ChatView } from '../chat/app/ChatView';
import { ChatMenu } from '../chat/menu/ChatMenu';
import { Home } from '../views/home/Home';
import type { ViewTable } from './definition';

const github = { icon: icons.github, iconColor: 'secondary' } as const;

export const sharedViews: ViewTable = {
  'main-menu': {
    render: (_view, context) => (
      <Home
        onNavigate={context.push}
        onBack={context.back}
        initialRestore={context.restoredSelection}
      />
    ),
    leader: { keys: ['h'], label: 'Home', icon: icons.back, iconColor: 'primary' },
  },
  chat: {
    render: (view, context) => (
      <ChatView
        chat={view.key}
        about={view.about}
        onBack={view.fromMenu ? context.back : undefined}
      />
    ),
    fullScreen: true,
  },
  'chat-menu': {
    render: (_view, context) => (
      <ChatMenu
        onNavigate={context.push}
        onBack={context.back}
        initialRestore={context.restoredSelection}
      />
    ),
    leader: { keys: ['c'], label: 'Chat', icon: icons.chat, iconColor: 'success' },
  },
  github: {
    render: (_view, context) => <GithubPage onBack={context.back} />,
    leader: { keys: ['g'], label: 'GitHub', ...github },
  },
  'github-pr-detail': {
    render: (view, context) => (
      <Page onBack={context.back}>
        <PullPane repo={view.repo} number={view.prNumber} />
      </Page>
    ),
    section: 'github',
  },
  'github-log-viewer': {
    render: (view, context) => (
      <GithubLogViewer
        repo={view.repo}
        jobId={view.jobId}
        jobName={view.jobName}
        onBack={context.back}
      />
    ),
    section: 'github',
  },
  worktrees: {
    render: (view, context) => (
      <WorktreesPage at={view.at} create={view.create} onBack={context.back} />
    ),
    leader: { keys: ['w'], label: 'Worktrees', icon: icons.worktree, iconColor: 'purple' },
  },
  'ai-usage': {
    render: (_view, context) => <AiUsage onBack={context.back} />,
    leader: { keys: ['a'], label: 'AI Usage', icon: icons.chart, iconColor: providerColors.openai },
  },
  tools: {
    render: ({ open }, context) => <ToolsPage open={open} onBack={context.back} />,
    leader: { keys: ['t', 'p'], label: 'Tools', icon: icons.gear, iconColor: 'info' },
  },
};
