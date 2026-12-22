import { Page } from '@visor/cli-shared/page/Page';
import { providerColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { AiUsage } from '@visor/cli-shared/views/ai-usage/AiUsage';
import { FreshStart } from '@visor/cli-shared/views/env-tools/FreshStart';
import { KillProcesses } from '@visor/cli-shared/views/env-tools/KillProcesses';
import { PortUsage } from '@visor/cli-shared/views/env-tools/PortUsage';
import { GithubLogViewer } from '@visor/cli-shared/views/github/GithubLogViewer';
import { GithubPage } from '@visor/cli-shared/views/github/GithubPage';
import { PullPane } from '@visor/cli-shared/views/github/pull/PullPane';
import { PackageUpgrade } from '@visor/cli-shared/views/packages/upgrade/PackageUpgrade';
import { ThemePicker } from '@visor/cli-shared/views/theme/ThemePicker';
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
  'package-upgrade': {
    render: (_view, context) => <PackageUpgrade onBack={context.back} />,
    section: 'tools',
    entry: { label: 'Upgrade a package', icon: icons.upgrade, iconColor: 'success' },
    leader: { keys: ['tu'], label: 'Upgrade', icon: icons.upgrade, iconColor: 'success' },
  },
  'port-usage': {
    render: (_view, context) => <PortUsage onBack={context.back} />,
    section: 'tools',
    entry: { label: 'Show port usage', icon: icons.terminal, iconColor: 'success' },
    leader: { keys: ['p', 'tp'], label: 'Ports', icon: icons.terminal, iconColor: 'success' },
  },
  'kill-processes': {
    render: (_view, context) => <KillProcesses onBack={context.back} />,
    section: 'tools',
    entry: { label: 'Kill processes', icon: icons.kill, iconColor: 'error' },
    leader: { keys: ['tk'], label: 'Kill Ports', icon: icons.kill, iconColor: 'error' },
  },
  'fresh-start': {
    render: (_view, context) => <FreshStart onBack={context.back} />,
    section: 'tools',
    entry: { label: 'Fresh start (clean install)', icon: icons.package, iconColor: 'warn' },
    leader: { keys: ['tf'], label: 'Fresh Install', icon: icons.rocket, iconColor: 'error' },
  },
  theme: {
    render: (_view, context) => <ThemePicker onBack={context.back} />,
    section: 'tools',
    entry: { label: 'Theme', icon: icons.palette, iconColor: 'purple' },
    leader: { keys: ['tt'], label: 'Theme', icon: icons.palette, iconColor: 'purple' },
  },
};
