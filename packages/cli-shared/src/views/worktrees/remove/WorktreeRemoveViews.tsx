import { TextAttributes } from '@opentui/core';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { Confirm } from '@visor/cli-shared/components/Confirm';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { FocusableCard } from '@visor/cli-shared/components/FocusableCard';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import type { BranchPull } from '@visor/cli-shared/features/github/api';
import { githubMergeColor } from '@visor/cli-shared/features/github/presenters';
import { hasUncommittedChanges } from '@visor/cli-shared/features/worktrees/git';
import { type CliColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Worktree } from '@visor/cli-shared/types/common';
import { useEffect, useEffectEvent } from 'react';

import { branchPullsQuery } from './branch-pulls';

/** What the branch's pull request came to, or that it has none; nothing until GitHub has answered. */
type PullStatus = BranchPull | 'none' | undefined;

/** An open pull request says whether it can merge, as its card does; a finished one, how it ended. */
const mergeWord = (pull: BranchPull) => (pull.state === 'open' ? pull.mergeable : pull.state);

// Merged is the one that says the worktree is done with, so it doesn't share mergeable's green.
const mergeColor = (hex: CliColors, pull: BranchPull) => {
  if (pull.state === 'merged') return hex.purple;

  return pull.state === 'closed' ? hex.error : githubMergeColor(hex, pull.mergeable);
};

const PullState = ({ pull }: { pull: PullStatus }) => {
  const hex = useHex();

  if (!pull) return null;

  if (pull === 'none') return <text fg={hex.muted}>no pull request</text>;

  return (
    <>
      <text fg={hex.muted}>#{pull.number}</text>
      <text fg={mergeColor(hex, pull)}>Merge: {mergeWord(pull)}</text>
    </>
  );
};

const WorktreeSelectItemLabel = ({
  name,
  branch,
  path,
  pull,
  isFocused,
}: {
  name: string;
  branch: string;
  path: string;
  pull: PullStatus;
  isFocused: boolean;
}) => {
  const hex = useHex();

  return (
    <FocusableCard isFocused={isFocused}>
      <text fg={isFocused ? hex.text : hex.secondary} attributes={TextAttributes.BOLD}>
        {name}
      </text>
      <box flexDirection="row" gap={2}>
        <text fg={hex.purple}>{icons.worktree}</text>
        <text fg={hex.muted} attributes={TextAttributes.ITALIC}>
          {branch}
        </text>
        <PullState pull={pull} />
      </box>
      <text fg={hex.muted}>{path}</text>
    </FocusableCard>
  );
};

const worktreeItem = (worktree: Worktree, index: number, pull: PullStatus) => ({
  // The state is part of what the filter matches, so "merged" finds the ones safe to remove.
  label: `${worktree.name} ${worktree.branch} ${worktree.path} ${pull && pull !== 'none' ? mergeWord(pull) : ''}`,
  value: String(index),
  renderLabel: (isFocused: boolean) => (
    <WorktreeSelectItemLabel
      name={worktree.name}
      branch={worktree.branch}
      path={worktree.path}
      pull={pull}
      isFocused={isFocused}
    />
  ),
});

type WorktreeListStepProps = {
  worktrees: Worktree[];
  worktreesRoot: string;
  onBack: () => void;
  onSelect: (index: number) => void;
};

export const WorktreeListStep = ({
  worktrees,
  worktreesRoot,
  onBack,
  onSelect,
}: WorktreeListStepProps) => {
  const hex = useHex();
  const { definition } = useApp();

  const pulls = useQuery(
    branchPullsQuery(definition.githubRepo, worktrees.map(({ branch }) => branch).filter(Boolean)),
  );

  const title = `Remove ${definition.worktree.label}`;

  if (worktrees.length === 0) {
    return (
      <box flexDirection="column" gap={1}>
        <Header icon={icons.worktree} title={title} />
        <text fg={hex.secondary}>No managed worktrees found in {worktreesRoot}</text>
      </box>
    );
  }

  // Outside a GitHub checkout there's nothing to say about any of them.
  const pullOf = (branch: string): PullStatus =>
    pulls.data ? (pulls.data[branch] ?? 'none') : undefined;

  const items = worktrees.map((worktree, index) =>
    worktreeItem(worktree, index, pullOf(worktree.branch)),
  );

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <Header icon={icons.worktree} title={title} />
      {pulls.error && <text fg={hex.muted}>{`GitHub: ${pulls.error.message}`}</text>}
      <FuzzySelect
        onBack={onBack}
        items={items}
        hideArrow
        placeholder="Filter worktrees..."
        onSelect={(value) => {
          onSelect(Number.parseInt(value, 10));
        }}
      />
    </box>
  );
};

export const CheckChanges = ({
  path,
  onClean,
  onDirty,
}: {
  path: string;
  onClean: () => void;
  onDirty: () => void;
}) => {
  const finish = useEffectEvent((dirty: boolean) => (dirty ? onDirty() : onClean()));

  useEffect(() => {
    void hasUncommittedChanges(path).then(finish);
  }, [path]);

  return <Spinner label="Checking for uncommitted changes..." />;
};

export const WorktreeForceRemoveConfirm = ({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) => {
  const hex = useHex();

  return (
    <box flexDirection="column" gap={1}>
      <text fg={hex.warn}>{icons.lightbulb} Worktree has uncommitted changes</text>
      <Confirm
        message="Force remove and discard local changes?"
        defaultValue={false}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </box>
  );
};

export const WorktreeRemoveConfirm = ({
  name,
  path,
  onConfirm,
  onCancel,
}: {
  name: string;
  path: string;
  onConfirm: () => void;
  onCancel: () => void;
}) => (
  <Confirm
    message={`Remove worktree '${name}' at '${path}'?`}
    defaultValue={false}
    onConfirm={onConfirm}
    onCancel={onCancel}
  />
);

export const WorktreeDeleteBranchConfirm = ({
  result,
  branch,
  onConfirm,
  onCancel,
}: {
  result: string;
  branch: string;
  onConfirm: () => void;
  onCancel: () => void;
}) => (
  <box flexDirection="column" gap={1}>
    <SuccessMessage message={result} />
    <Confirm
      message={`Also delete local branch '${branch}'?`}
      defaultValue={false}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  </box>
);

export const WorktreeRemoveResult = ({ error, result }: { error: string; result: string[] }) => (
  <box flexDirection="column" gap={1}>
    {error ? (
      <ErrorMessage message={error} />
    ) : (
      result.map((message) => <SuccessMessage key={message} message={message} />)
    )}
    <KeyHint
      hints={[
        { key: 'any key', label: 'Continue' },
        { key: 'q', label: 'Back' },
      ]}
    />
  </box>
);
