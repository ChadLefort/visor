import { Page } from '@visor/cli-shared/page/Page';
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

export const sharedViews: ViewTable = {
  'main-menu': {
    render: (_view, context) => <Home onBack={context.back} />,
  },
  chat: {
    render: (view, context) => (
      <ChatView
        chat={view.key}
        about={view.about}
        onBack={view.fromMenu ? context.back : undefined}
      />
    ),
    section: 'chat',
    fullScreen: true,
  },
  'chat-menu': {
    render: (_view, context) => <ChatMenu onBack={context.back} />,
  },
  github: {
    render: (_view, context) => <GithubPage onBack={context.back} />,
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
  },
  'ai-usage': {
    render: (_view, context) => <AiUsage onBack={context.back} />,
  },
  tools: {
    render: ({ open }, context) => <ToolsPage open={open} onBack={context.back} />,
  },
};
