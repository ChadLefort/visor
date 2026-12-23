import { useQueryClient } from '@tanstack/react-query';
import { useAppConfig } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { githubKey } from '@visor/cli-shared/features/github/queries';
import { JIRA_ISSUES_KEY } from '@visor/cli-shared/features/jira/queries';
import { WORKTREES_KEY } from '@visor/cli-shared/features/worktrees/queries';
import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import { groupRows } from '@visor/cli-shared/page/groups';
import { Page } from '@visor/cli-shared/page/Page';
import { RowList } from '@visor/cli-shared/page/RowList';
import { TextColumn } from '@visor/cli-shared/page/TextColumn';

import { useAiUsageQuery } from '../ai-usage/useAiUsageQuery';
import { usageGroup } from './usage-group';
import { useNeedsGroup } from './useNeedsGroup';
import { useRunningGroup } from './useRunningGroup';

const READ_FROM = [githubKey(), JIRA_ISSUES_KEY, WORKTREES_KEY];

const HomeRows = () => {
  const client = useQueryClient();
  const { toast } = useToast();
  const openView = useOpenView();
  const usage = useAiUsageQuery(useAppConfig().ai_usage);

  const groups = [
    useNeedsGroup(),
    useRunningGroup(),
    usageGroup(usage, () => openView({ name: 'ai-usage' })),
  ];

  const refresh = () => {
    toast('Refreshing...', 'info');

    for (const queryKey of READ_FROM) void client.invalidateQueries({ queryKey });

    void usage.refresh();
  };

  return (
    <RowList
      name="home"
      rows={groupRows(groups)}
      acts={[{ key: 'r', label: 'Refresh', run: refresh }]}
    />
  );
};

export const Home = ({ onBack }: { onBack: () => void }) => (
  <Page onBack={onBack}>
    <TextColumn>
      <HomeRows />
    </TextColumn>
  </Page>
);
