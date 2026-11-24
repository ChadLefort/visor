import type { GitAction, GitPreview } from '@visor/shared/git';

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

/** What a preview's confirm button says: the action itself, not a bare "Confirm". */
export const actionVerb = (action: GitAction) => VERBS[action.kind];

/**
 * What a refused action leads with instead: the first thing the server offers, like stashing around
 * a rebase, which takes the action's place as the next step.
 */
export const insteadOf = (preview: GitPreview) =>
  preview.refused ? preview.alternatives[0] : undefined;
