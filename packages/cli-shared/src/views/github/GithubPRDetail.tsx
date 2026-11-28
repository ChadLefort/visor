import { useQuery } from '@tanstack/react-query';
import { AsyncResultView } from '@visor/cli-shared/components/AsyncResultView';
import { fetchPRDetail } from '@visor/cli-shared/features/github/api';
import { resultQuery } from '@visor/cli-shared/query-client';
import type { View } from '@visor/cli-shared/types/view';

import { GithubPRDetailContent } from './GithubPRDetailContent';

type GithubPRDetailProps = {
  repo: string;
  prNumber: number;
  onNavigate: (view: View) => void;
  onBack: () => void;
};

export const GithubPRDetail = ({ repo, prNumber, onNavigate, onBack }: GithubPRDetailProps) => {
  const query = useQuery(
    resultQuery(['github-pr', repo, prNumber], () => fetchPRDetail(prNumber, repo)),
  );

  return (
    <AsyncResultView
      query={query}
      loadingLabel={`Loading PR #${prNumber}...`}
      errorHint={`Could not load PR #${prNumber}`}
      onBack={onBack}
      renderData={(pr) => (
        <GithubPRDetailContent
          pr={pr}
          repo={repo}
          prNumber={prNumber}
          onNavigate={onNavigate}
          onBack={onBack}
          loading={query.isFetching}
          onRefresh={() => void query.refetch()}
        />
      )}
    />
  );
};
