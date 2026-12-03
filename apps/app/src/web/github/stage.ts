import { PULL_STATE_LABELS } from '@visor/shared/github/github-stage';
import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from 'lucide-react';

export const PULL_STATES = {
  open: { label: PULL_STATE_LABELS.open, icon: GitPullRequest },
  draft: { label: PULL_STATE_LABELS.draft, icon: GitPullRequestDraft },
  merged: { label: PULL_STATE_LABELS.merged, icon: GitMerge },
  closed: { label: PULL_STATE_LABELS.closed, icon: GitPullRequestClosed },
} as const;
