import type { View } from '@visor/cli-shared/app/view';
import { fetchReviewRequests } from '@visor/cli-shared/features/github/api';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';

import { GithubPrList } from './GithubPrList';
import { GithubRepoFlow } from './GithubRepoFlow';

type GithubReviewRequestsProps = {
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

export const GithubReviewRequests = ({
  onNavigate,
  onBack,
  initialRestore,
}: GithubReviewRequestsProps) => (
  <GithubRepoFlow onBack={onBack} initialRestore={initialRestore}>
    {({ repo, onBack: onRepoBack, initialRestore: listRestore }) => (
      <GithubPrList
        title={`${repo.nameWithOwner} Review Requests`}
        loadingLabel="Loading review requests..."
        emptyLabel="No review requests"
        fetcher={() => fetchReviewRequests(repo.nameWithOwner)}
        queryKey={['github-review-requests', repo.nameWithOwner]}
        repo={repo.nameWithOwner}
        onNavigate={onNavigate}
        onBack={onRepoBack}
        initialRestore={listRestore}
      />
    )}
  </GithubRepoFlow>
);
