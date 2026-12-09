import { deleteBranch, removeWorktree } from '@visor/cli-shared/features/worktrees/git';
import type { Worktree } from '@visor/cli-shared/features/worktrees/git';
import { usePatchState } from '@visor/cli-shared/hooks/usePatchState';

import { useResultStepKeyboard } from './useResultStepKeyboard';

type WorktreeRemoveStep =
  | 'select'
  | 'check-changes'
  | 'confirm-force'
  | 'confirm-remove'
  | 'removing'
  | 'confirm-delete-branch'
  | 'result';

const initialState = {
  step: 'select' as WorktreeRemoveStep,
  selectedIdx: -1,
  forceRemove: false,
  result: [] as string[],
  error: '',
};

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
  const [{ step, selectedIdx, forceRemove, result, error }, update] = usePatchState(initialState);

  const selected = worktrees[selectedIdx];

  const resetFlow = () => {
    update(initialState);
    refresh();
  };

  useResultStepKeyboard(step === 'result', onBack, resetFlow);

  return {
    step,
    selected,
    result,
    error,
    selectWorktree: (index: number) => update({ selectedIdx: index, step: 'check-changes' }),
    showCleanState: () => update({ step: 'confirm-remove' }),
    showDirtyState: () => update({ step: 'confirm-force' }),
    confirmForceRemove: () => update({ forceRemove: true, step: 'confirm-remove' }),
    confirmRemove: async () => {
      if (!selected) return;

      update({ step: 'removing' });

      const response = await removeWorktree(repo, selected.path, forceRemove);

      if (!response.ok) {
        update({ error: response.error || 'Failed to remove worktree', step: 'result' });

        return;
      }

      update({
        result: [`Removed worktree: ${selected.name}`],
        step: selected.branch !== '(detached)' ? 'confirm-delete-branch' : 'result',
      });
    },
    confirmDeleteBranch: async () => {
      if (!selected) return;

      const message = await getDeleteBranchMessage(repo, selected.branch);

      update((current) => ({ result: [...current.result, message], step: 'result' }));
    },
    finishWithoutDeletingBranch: () => update({ step: 'result' }),
  };
};
