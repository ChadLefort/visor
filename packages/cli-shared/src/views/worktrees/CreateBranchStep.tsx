import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { ensureBranch } from '@visor/cli-shared/features/worktrees/git';
import { useEffect, useEffectEvent } from 'react';

export type CreateBranchStepProps = {
  repo: string;
  branchName: string;
  baseRef: string;
  onCreated: () => void;
  onError: (msg: string) => void;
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
    void ensureBranch(repo, branchName, baseRef).then((result) =>
      result.ok ? created() : failed(result.error),
    );
  }, [repo, branchName, baseRef]);

  return <PaneLoader label={`Creating branch "${branchName}"...`} />;
};
