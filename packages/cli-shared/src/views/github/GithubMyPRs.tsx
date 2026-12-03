import type { View } from '@visor/cli-shared/app/view';
import { fetchMyPRs } from '@visor/cli-shared/features/github/api';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';

import { GithubPrList } from './GithubPrList';
import { GithubRepoFlow } from './GithubRepoFlow';

type GithubMyPRsProps = {
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

export const GithubMyPRs = ({ onNavigate, onBack, initialRestore }: GithubMyPRsProps) => (
  <GithubRepoFlow onBack={onBack} initialRestore={initialRestore}>
    {({ repo, onBack: onRepoBack, initialRestore: listRestore }) => (
      <GithubPrList
        title={`${repo.nameWithOwner} PRs`}
        loadingLabel="Loading PRs..."
        emptyLabel="No open PRs"
        errorHint="Is gh CLI authenticated? Run: gh auth login"
        fetcher={() => fetchMyPRs(repo.nameWithOwner)}
        queryKey={['github-my-prs', repo.nameWithOwner]}
        repo={repo.nameWithOwner}
        onNavigate={onNavigate}
        onBack={onRepoBack}
        initialRestore={listRestore}
      />
    )}
  </GithubRepoFlow>
);
