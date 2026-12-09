import { cssVars } from '@visor/shared/appearance/css-vars';
import type { GithubLabel, GithubPull, GithubStackPlace } from '@visor/shared/github/github';
import {
  PULL_REVIEWS,
  pullConflicts,
  pullIconStage,
  pullStage,
  pullState,
  pullStatusLabel,
} from '@visor/shared/github/github-stage';
import type { PullLike } from '@visor/shared/github/github-stage';
import { hc } from 'hono/client';
import { Layers } from 'lucide-react';
import type { FC } from 'react';

import type { GithubImagesApp } from '~/server/github/route';
import '~/web/shared/assets/stage.css';
import { PhotoAvatar } from '~/web/shared/PhotoAvatar';
import { StatusMark } from '~/web/shared/StatusMark';

import { PULL_STATES } from './stage';

const API = '/api';
const avatars = hc<GithubImagesApp>(API).github.avatar;

export const PullStateIcon: FC<{ pull: PullLike; size?: number }> = ({ pull, size = 18 }) => {
  const state = pullState(pull);
  const Icon = PULL_STATES[state].icon;
  const { label } = PULL_STATES[state];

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
  const Icon = PULL_STATES[state].icon;

  return (
    <span className="pull-state-pill" data-state={state} data-stage={pullStage(pull)}>
      <Icon size={16} aria-hidden="true" />
      {PULL_STATES[state].label}
    </span>
  );
};

export const PullStatus: FC<{ pull: PullLike }> = ({ pull }) => {
  const stage = pullStage(pull);

  return (
    <span className="status-label" data-stage={stage}>
      <StatusMark stage={stage} />
      {pullStatusLabel(pull)}
    </span>
  );
};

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

const REVIEW_TONES: Record<keyof typeof PULL_REVIEWS, string> = {
  approved: 'badge-accent',
  changes: 'badge-danger',
  required: 'badge-warning',
};

// The label's own color only tints its dot, so every label reads the same in any theme.
export const LabelPill: FC<{ label: GithubLabel }> = ({ label }) => (
  <span
    className="label-pill"
    title={label.description}
    style={label.color ? cssVars({ '--label-color': `#${label.color}` }) : undefined}
  >
    <span className="label-dot" aria-hidden="true" />
    {label.name}
  </span>
);

export const ReviewBadge: FC<{ review: GithubPull['review'] }> = ({ review }) =>
  review === 'none' ? null : (
    <span className={`badge ${REVIEW_TONES[review]}`}>{PULL_REVIEWS[review].label}</span>
  );

const block = (index: number, added: number, total: number) => {
  if (!total) return 'none';

  return index < added ? 'added' : 'removed';
};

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

export const Avatar: FC<{ login: string; avatar?: string }> = ({ login, avatar }) => (
  <PhotoAvatar name={login} src={avatar && `${API}${avatars.$path({ query: { u: avatar } })}`} />
);
