import { deleteBranch, removeWorktree } from '@visor/cli-shared/features/worktrees/git';
import type { Worktree } from '@visor/cli-shared/features/worktrees/git';

import { useWorktreeRemoveStore } from './remove/store';
import { useResultStepKeyboard } from './useResultStepKeyboard';

type UseWorktreeRemoveControllerOptions = {
  repo: string;
  worktrees: Worktree[];
  refresh: () => void;
  onBack: () => void;
};

// Git refuses to delete a branch whose commits aren't merged anywhere. That refusal stands: with
// the worktree gone, the branch is the only thing still holding those commits.
const getDeleteBranchMessage = async (repo: string, branch: string) => {
  const response = await deleteBranch(repo, branch);

  if (response.ok) return `Deleted branch: ${branch}`;

  return `Kept branch ${branch}, which Git wouldn't delete: ${response.error.trim()}`;
};

export const useWorktreeRemoveController = ({
  repo,
  worktrees,
  refresh,
  onBack,
}: UseWorktreeRemoveControllerOptions) => {
  const {
    step,
    selectedIdx,
    forceRemove,
    result,
    error,
    setStep,
    setSelectedIdx,
    setForceRemove,
    setResult,
    appendResult,
    setError,
    reset,
  } = useWorktreeRemoveStore();

  const selected = worktrees[selectedIdx];

  const resetFlow = () => {
    reset();
    refresh();
  };

  useResultStepKeyboard(step === 'result', onBack, resetFlow);

  return {
    step,
    selected,
    result,
    error,
    selectWorktree: (index: number) => {
      setSelectedIdx(index);
      setStep('check-changes');
    },
    showCleanState: () => setStep('confirm-remove'),
    showDirtyState: () => setStep('confirm-force'),
    confirmForceRemove: () => {
      setForceRemove(true);
      setStep('confirm-remove');
    },
    // Imperative remove flow keeps side effects in execution order
    // fallow-ignore-next-line complexity
    confirmRemove: async () => {
      if (!selected) return;

      setStep('removing');

      const response = await removeWorktree(repo, selected.path, forceRemove);

      if (!response.ok) {
        setError(response.error || 'Failed to remove worktree');
        setStep('result');

        return;
      }

      setResult([`Removed worktree: ${selected.name}`]);
      setStep(selected.branch !== '(detached)' ? 'confirm-delete-branch' : 'result');
    },
    confirmDeleteBranch: async () => {
      if (!selected) return;

      appendResult(await getDeleteBranchMessage(repo, selected.branch));
      setStep('result');
    },
    finishWithoutDeletingBranch: () => setStep('result'),
  };
};
