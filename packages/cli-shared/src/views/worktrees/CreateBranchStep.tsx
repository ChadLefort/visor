import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import {
  branchExists,
  createBranch,
  validateWorktreeName,
} from '@visor/cli-shared/features/worktrees/git';
import { useEffect, useEffectEvent } from 'react';

export type CreateBranchStepProps = {
  repo: string;
  branchName: string;
  baseRef: string;
  onCreated: () => void;
  onError: (msg: string) => void;
};

export const runCreateBranchStep = async ({
  repo,
  branchName,
  baseRef,
  onCreated,
  onError,
}: CreateBranchStepProps) => {
  const nameError = await validateWorktreeName(branchName);

  if (nameError) {
    onError(nameError);

    return;
  }

  if (await branchExists(repo, branchName)) {
    onCreated();

    return;
  }

  const result = await createBranch(repo, branchName, baseRef);

  if (!result.ok) {
    onError(result.error || 'Failed to create branch');

    return;
  }

  onCreated();
};

export const CreateBranchStep = ({
  repo,
  branchName,
  baseRef,
  onCreated,
  onError,
}: CreateBranchStepProps) => {
  const created = useEffectEvent(onCreated);
  const failed = useEffectEvent(onError);

  useEffect(() => {
    void runCreateBranchStep({ repo, branchName, baseRef, onCreated: created, onError: failed });
  }, [repo, branchName, baseRef]);

  return <PaneLoader label={`Creating branch "${branchName}"...`} />;
};
