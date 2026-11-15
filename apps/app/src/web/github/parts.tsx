import type { GithubLabel, GithubPull, GithubStackPlace } from '@visor/shared/github';
import {
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Layers,
} from 'lucide-react';
import { type CSSProperties, type FC, useState } from 'react';

import '@/web/shared/assets/stage.css';
import { StatusMark } from '@/web/shared/StatusMark';

import {
  pullConflicts,
  pullIconStage,
  type PullLike,
  pullStage,
  pullState,
  pullStatusLabel,
} from './stage';

const STATES = {
  open: { label: 'Open', icon: GitPullRequest },
  draft: { label: 'Draft', icon: GitPullRequestDraft },
  merged: { label: 'Merged', icon: GitMerge },
  closed: { label: 'Closed', icon: GitPullRequestClosed },
} as const;

export const PullStateIcon: FC<{ pull: PullLike; size?: number }> = ({ pull, size = 18 }) => {
  const state = pullState(pull);
  const Icon = STATES[state].icon;
  const { label } = STATES[state];

  return (
    <span
      className="pull-state-icon"
      data-state={state}
      data-stage={pullIconStage(pull)}
      role="img"
      aria-label={pullConflicts(pull) ? `${label}, conflicts with the base branch` : label}
    >
      <Icon size={size} />
    </span>
  );
};

export const PullStatePill: FC<{ pull: PullLike }> = ({ pull }) => {
  const state = pullState(pull);
  const Icon = STATES[state].icon;

  return (
    <span className="pull-state-pill" data-state={state} data-stage={pullStage(pull)}>
      <Icon size={16} aria-hidden="true" />
      {STATES[state].label}
    </span>
  );
};

// A pull request's state and review in its stage's color, drawn like a Jira status beside it.
export const PullStatus: FC<{ pull: PullLike }> = ({ pull }) => {
  const stage = pullStage(pull);

  return (
    <span className="status-label" data-stage={stage}>
      <StatusMark stage={stage} />
      {pullStatusLabel(pull)}
    </span>
  );
};

// Like GitHub's rows: where the pull request sits in its stack, counted up from the base branch.
export const StackPlace: FC<{ stack: GithubStackPlace }> = ({ stack }) => (
  <span className="pull-stack" title={`Stack #${stack.number}`}>
    <Layers size={14} aria-hidden="true" />
    <span aria-hidden="true">
      {stack.position}/{stack.size}
    </span>
    <span className="sr-only">
      {stack.position} of {stack.size} in stack #{stack.number}
    </span>
  </span>
);

const REVIEWS: Record<GithubPull['review'], { label: string; tone: string } | undefined> = {
  approved: { label: 'Approved', tone: 'badge-accent' },
  changes: { label: 'Changes requested', tone: 'badge-danger' },
  required: { label: 'Review required', tone: 'badge-warning' },
  none: undefined,
};

// The label's own color only tints its dot, so every label reads the same in any theme.
export const LabelPill: FC<{ label: GithubLabel }> = ({ label }) => (
  <span
    className="label-pill"
    title={label.description}
    style={label.color ? ({ '--label-color': `#${label.color}` } as CSSProperties) : undefined}
  >
    <span className="label-dot" aria-hidden="true" />
    {label.name}
  </span>
);

export const ReviewBadge: FC<{ review: GithubPull['review'] }> = ({ review }) => {
  const badge = REVIEWS[review];

  return badge ? <span className={`badge ${badge.tone}`}>{badge.label}</span> : null;
};

const block = (index: number, added: number, total: number) => {
  if (!total) return 'none';

  return index < added ? 'added' : 'removed';
};

// Like GitHub's: counts plus five blocks split between additions and deletions.
export const DiffStat: FC<{ additions: number; deletions: number }> = ({
  additions,
  deletions,
}) => {
  const total = additions + deletions;
  const added = total ? Math.round((additions / total) * 5) : 0;

  return (
    <span className="diff-stat mono" aria-label={`${additions} additions, ${deletions} deletions`}>
      <span className="diff-stat-added">+{additions}</span>
      <span className="diff-stat-removed">−{deletions}</span>
      <span className="diff-stat-blocks" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <span key={index} data-kind={block(index, added, total)} />
        ))}
      </span>
    </span>
  );
};

/** Someone's initials in a photo's place, at the photo's `size` when it's other than 24 px. */
export const Initials: FC<{ name: string; size?: number }> = ({ name, size }) => (
  <span
    className="avatar-initials"
    aria-hidden="true"
    style={size ? { width: size, height: size } : undefined}
  >
    {name
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || '?'}
  </span>
);

/** Someone's GitHub photo through the app's avatar route, or their initials without one. */
export const Avatar: FC<{ login: string; avatar?: string }> = ({ login, avatar }) => {
  const [failed, setFailed] = useState(false);

  if (!avatar || failed) return <Initials name={login} />;

  return (
    <img
      className="avatar-image"
      src={`/api/github/avatar?u=${encodeURIComponent(avatar)}`}
      alt=""
      width={24}
      height={24}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
};
