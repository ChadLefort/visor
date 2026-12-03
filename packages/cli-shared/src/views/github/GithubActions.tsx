import type { View } from '@visor/cli-shared/app/view';
import { AsyncFuzzySelect } from '@visor/cli-shared/components/AsyncFuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import { fetchAllRuns } from '@visor/cli-shared/features/github/api';
import type { GithubRepo } from '@visor/cli-shared/features/github/api';
import { githubRunToItem } from '@visor/cli-shared/features/github/presenters';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { GithubRepoFlow } from './GithubRepoFlow';

type GithubActionsProps = {
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

const GithubRunsSelect = ({
  repo,
  onNavigate,
  onBack,
  initialRestore,
}: {
  repo: GithubRepo;
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
}) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <Header icon={icons.bolt} title={`${repo.nameWithOwner} Actions`} />
      <AsyncFuzzySelect
        fetcher={() => fetchAllRuns(repo.nameWithOwner)}
        queryKey={['github-runs', repo.nameWithOwner]}
        loadingLabel="Loading actions..."
        emptyLabel="No recent runs"
        placeholder="Filter runs..."
        onBack={onBack}
        initialRestore={initialRestore}
        toItem={(run) => githubRunToItem(hex, run)}
        onSelectItem={(run, restore) =>
          onNavigate(
            {
              name: 'github-run-jobs',
              repo: repo.nameWithOwner,
              runId: run.id,
            },
            restore,
          )
        }
      />
    </box>
  );
};

export const GithubActions = ({ onNavigate, onBack, initialRestore }: GithubActionsProps) => (
  <GithubRepoFlow onBack={onBack} initialRestore={initialRestore}>
    {({ repo, onBack: onRepoBack, initialRestore: listRestore }) => (
      <GithubRunsSelect
        repo={repo}
        onNavigate={onNavigate}
        onBack={onRepoBack}
        initialRestore={listRestore}
      />
    )}
  </GithubRepoFlow>
);
