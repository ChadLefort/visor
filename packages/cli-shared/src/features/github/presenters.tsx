import { TextAttributes } from '@opentui/core';
import { usePaneFocused } from '@visor/cli-shared/app/focus';
import { FocusableCard } from '@visor/cli-shared/components/FocusableCard';
import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';
import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import type {
  GithubCheck,
  GithubCheckState,
  GithubJob,
  GithubPull,
  GithubRun,
} from '@visor/shared/github/github';
import type { ReactNode } from 'react';

import type { GithubPullChecks, GithubRepo } from './api';
import { GithubDiffStats } from './GithubDiffStats';
import { checkColor, checkIcon } from './status';

const truncateOneLine = (value: string, maxLength: number) => {
  const singleLine = value.replaceAll(/\s+/g, ' ').trim();

  if (singleLine.length <= maxLength) return singleLine;

  return `${singleLine.slice(0, maxLength - 1)}…`;
};

const githubChecksColor = (hex: CliColors, checks: GithubCheck[]): string => {
  if (checks.length === 0) return hex.muted;

  if (checks.every((check) => check.state === 'passed')) return hex.success;

  return hex.error;
};

export const githubReviewColor = (hex: CliColors, review: GithubPull['review']): string => {
  if (review === 'approved') return hex.success;

  if (review === 'changes') return hex.error;

  return hex.warn;
};

export const githubMergeColor = (hex: CliColors, mergeable: GithubPull['mergeable']): string => {
  if (mergeable === 'mergeable') return hex.success;

  if (mergeable === 'conflicting') return hex.error;

  return hex.warn;
};

export const passedChecks = (checks: GithubCheck[]) =>
  `${checks.filter((check) => check.state === 'passed').length}/${checks.length}`;

export const githubPrToItem = (
  hex: CliColors,
  { pull, checks, changedFiles }: GithubPullChecks,
): SelectMenuItem => ({
  label: `#${pull.number} ${pull.title} ${pull.author} ${pull.branch} ${pull.review} ${pull.mergeable}`,
  value: String(pull.number),
  renderLabel: (isFocused: boolean) => (
    <FocusableCard isFocused={isFocused}>
      <text fg={isFocused ? hex.text : hex.secondary} attributes={TextAttributes.BOLD}>
        #{pull.number} {pull.title}
      </text>
      <box flexDirection="row" gap={2}>
        <text fg={hex.primary}>@{pull.author || 'unknown'}</text>
        <text fg={hex.muted} attributes={TextAttributes.ITALIC}>
          {pull.branch}
        </text>
      </box>
      <box flexDirection="row" gap={2}>
        <text fg={githubChecksColor(hex, checks)}>Checks: {passedChecks(checks)}</text>
        <text fg={githubReviewColor(hex, pull.review)}>Review: {pull.review}</text>
      </box>
      <box flexDirection="row" gap={2}>
        <text fg={githubMergeColor(hex, pull.mergeable)}>Merge: {pull.mergeable}</text>
        <GithubDiffStats
          additions={pull.additions}
          deletions={pull.deletions}
          changedFiles={changedFiles}
        />
      </box>
    </FocusableCard>
  ),
});

type GithubStatusItemOptions = {
  label: string;
  value: string;
  name: string;
  state: GithubCheckState;
  borderColor?: string;
  details?: ReactNode;
  flexDirection?: 'row' | 'column';
};

const buildGithubStatusItem = (
  hex: CliColors,
  {
    label,
    value,
    name,
    state,
    borderColor,
    details,
    flexDirection = 'row',
  }: GithubStatusItemOptions,
): SelectMenuItem => {
  const color = checkColor(hex, state);
  const icon = checkIcon(state);

  return {
    label,
    value,
    renderLabel: (isFocused: boolean) => (
      <FocusableCard
        isFocused={isFocused}
        borderColor={borderColor ?? color}
        flexDirection={flexDirection}
        gap={1}
      >
        <box flexDirection="row" gap={1}>
          <text fg={color}>{icon}</text>
          <box flexGrow={1}>
            <text fg={isFocused ? hex.text : hex.secondary} attributes={TextAttributes.BOLD}>
              {name}
            </text>
          </box>
          <text fg={color}>{state.toUpperCase()}</text>
        </box>
        {details}
      </FocusableCard>
    ),
  };
};

const GithubRepoLabel = ({ repo, isFocused }: { repo: GithubRepo; isFocused: boolean }) => {
  const hex = useHex();

  const active = usePaneFocused();
  const lit = isFocused && active;

  return (
    <box flexDirection="row" gap={2}>
      <text fg={lit ? hex.primary : hex.secondary}>{repo.isPrivate ? '󰌾' : '󰒃'}</text>
      <text fg={lit ? hex.primary : hex.text}>{repo.nameWithOwner}</text>
      {repo.description ? (
        <text fg={lit ? hex.primary : hex.muted}>{truncateOneLine(repo.description, 90)}</text>
      ) : null}
    </box>
  );
};

export const githubRepoToItem = (repo: GithubRepo): SelectMenuItem => ({
  label: `${repo.nameWithOwner} ${repo.description}`,
  value: repo.nameWithOwner,
  renderLabel: (isFocused: boolean) => <GithubRepoLabel repo={repo} isFocused={isFocused} />,
});

export const githubRunToItem = (hex: CliColors, run: GithubRun): SelectMenuItem => {
  const age = relativeTime(run.createdAt);

  return buildGithubStatusItem(hex, {
    label: `${run.workflow} ${run.state.toUpperCase()} ${run.branch}`,
    value: String(run.id),
    name: run.workflow,
    state: run.state,
    details: (
      <box flexDirection="row" gap={2}>
        <text fg={hex.muted} attributes={TextAttributes.ITALIC}>
          {run.branch}
        </text>
        {age && <text fg={hex.muted}>{age}</text>}
      </box>
    ),
    flexDirection: 'column',
  });
};

export const githubJobToItem = (hex: CliColors, job: GithubJob): SelectMenuItem =>
  buildGithubStatusItem(hex, {
    label: `${job.name} ${job.state.toUpperCase()}`,
    value: String(job.id),
    name: job.name,
    state: job.state,
  });

export const githubCheckToItem = (hex: CliColors, check: GithubCheck): SelectMenuItem => {
  const name = check.workflow ? `${check.workflow} / ${check.name}` : check.name;

  return buildGithubStatusItem(hex, {
    label: `${name} ${check.state.toUpperCase()}`,
    value: String(check.jobId ?? check.name),
    name,
    state: check.state,
  });
};
