import { useToast } from '@visor/cli-shared/components/Toast';
import { approvePR, openPRDiff, openPRInBrowser } from '@visor/cli-shared/features/github/api';
import type { GithubPullPage } from '@visor/cli-shared/features/github/api';
import type { View } from '@visor/cli-shared/types/view';
import { useState } from 'react';

import { GithubPRChecksView } from './GithubPRChecksView';
import { GithubPROverview } from './GithubPROverview';
import { useGithubPRDetailKeyboard } from './pr-detail/keyboard';

type GithubPRDetailContentProps = {
  pr: GithubPullPage;
  repo: string;
  prNumber: number;
  onNavigate: (view: View) => void;
  onBack: () => void;
  loading: boolean;
  onRefresh: () => void;
};

const createSelectCheckAction =
  (pr: GithubPullPage, repo: string, onNavigate: (view: View) => void) => (value: string) => {
    const jobId = Number(value);

    if (!jobId) return;

    const check = pr.checks.find((entry) => entry.jobId === jobId);

    onNavigate({ name: 'github-log-viewer', repo, jobId, jobName: check?.name ?? 'Job' });
  };

const createDiffAction =
  (prNumber: number, baseRefName: string, toast: ReturnType<typeof useToast>['toast']) => () => {
    void openPRDiff(prNumber, baseRefName).then((result) => {
      if (result.ok) {
        toast('Opened diff in new tmux window', 'info');
      } else {
        toast(result.error, 'error');
      }
    });
  };

const createApproveAction =
  (
    prNumber: number,
    repo: string,
    onRefresh: () => void,
    toast: ReturnType<typeof useToast>['toast'],
  ) =>
  () => {
    toast(`Approving PR #${prNumber}...`, 'info');

    void approvePR(prNumber, repo).then((result) => {
      if (result.ok) {
        toast(`Approved PR #${prNumber}`, 'success');
        onRefresh();
      } else {
        toast(result.error, 'error');
      }
    });
  };

const useGithubPRDetailActions = ({
  pr,
  repo,
  prNumber,
  onNavigate,
  loading,
  onRefresh,
  setView,
}: {
  pr: GithubPullPage;
  repo: string;
  prNumber: number;
  onNavigate: (view: View) => void;
  loading: boolean;
  onRefresh: () => void;
  setView: (view: 'overview' | 'checks') => void;
}) => {
  const { toast } = useToast();

  return {
    selectCheck: createSelectCheckAction(pr, repo, onNavigate),
    refresh: () => {
      if (loading) return;

      toast('Refreshing...', 'info');
      onRefresh();
    },
    open: () => {
      void openPRInBrowser(prNumber, repo);
      toast('Opened in browser', 'info');
    },
    openComments: () => onNavigate({ name: 'github-pr-comments', repo, prNumber }),
    openChecks: () => {
      if (pr.checks.length === 0) return;

      setView('checks');
    },
    openDiff: createDiffAction(prNumber, pr.pull.base, toast),
    approve: createApproveAction(prNumber, repo, onRefresh, toast),
  };
};

export const GithubPRDetailContent = ({
  pr,
  repo,
  prNumber,
  onNavigate,
  onBack,
  loading,
  onRefresh,
}: GithubPRDetailContentProps) => {
  const [view, setView] = useState<'overview' | 'checks'>('overview');

  const actions = useGithubPRDetailActions({
    pr,
    repo,
    prNumber,
    onNavigate,
    loading,
    onRefresh,
    setView,
  });

  useGithubPRDetailKeyboard({
    back: onBack,
    refresh: actions.refresh,
    open: actions.open,
    comments: actions.openComments,
    checks: actions.openChecks,
    diff: actions.openDiff,
    approve: actions.approve,
  });

  if (view === 'checks') {
    return (
      <GithubPRChecksView
        pr={pr}
        onBack={() => setView('overview')}
        onSelectCheck={actions.selectCheck}
      />
    );
  }

  return <GithubPROverview pr={pr} />;
};
