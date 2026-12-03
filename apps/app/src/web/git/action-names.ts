import type { GitAction, GitPreview } from '@visor/shared/git/git';

const VERBS: Record<GitAction['kind'], string> = {
  stage: 'Stage',
  unstage: 'Unstage',
  discard: 'Discard changes',
  commit: 'Commit',
  pull: 'Pull',
  push: 'Push',
  rebase: 'Rebase',
  merge: 'Merge',
  'fast-forward': 'Fast-forward',
  'cherry-pick': 'Cherry-pick',
  rewrite: 'Rewrite history',
  'branch-create': 'Create branch',
  checkout: 'Check out',
  revert: 'Revert',
  reset: 'Reset',
  'branch-delete': 'Delete branch',
  continue: 'Continue',
  abort: 'Abort',
};

export const actionVerb = (action: GitAction) => VERBS[action.kind];

export const insteadOf = (preview: GitPreview) =>
  preview.refused ? preview.alternatives[0] : undefined;
