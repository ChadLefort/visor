import type { GitAction, GitAsk, GitOperation, GitPreview } from './git';

export const GIT_ACTION_VERBS: Record<GitAction['kind'], string> = {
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

export const actionVerb = (action: GitAction) => GIT_ACTION_VERBS[action.kind];

export const insteadOf = (preview: GitPreview) =>
  preview.refused ? preview.alternatives[0] : undefined;

const DIRECT = new Set<GitAction['kind']>(['stage', 'unstage', 'commit', 'continue']);

export const runsDirectly = (action: GitAction) => DIRECT.has(action.kind);

export const previewLists = ({ details, lost, conflicts = [] }: GitPreview) =>
  [
    { label: 'It carries', items: details },
    { label: 'It would lose', items: lost },
    { label: 'It would stop on', items: conflicts },
  ].filter(({ items }) => items.length > 0);

export const undoNote = ({ undoable, refused }: GitPreview) =>
  undoable || refused ? undefined : "This can't be undone.";

export const AGENT_ASK = { title: 'Visor is working here', confirm: 'Run anyway' };

export const AGENT_NOTE =
  'Visor is working in this checkout. A commit now can include its unfinished edits.';

export const ASKED: Record<GitAsk['intent'], string> = {
  commit: 'Asked Visor to commit',
  resolve: 'Asked Visor to resolve the conflicts',
  explain: 'Asked Visor about the commit',
};

const OPERATIONS: Record<GitOperation['kind'], { verb: string; onto: string }> = {
  rebase: { verb: 'Rebasing', onto: 'Rebasing onto' },
  merge: { verb: 'Merging', onto: 'Merging' },
  'cherry-pick': { verb: 'Cherry-picking', onto: 'Cherry-picking' },
  revert: { verb: 'Reverting', onto: 'Reverting' },
};

export const operationWords = ({ kind, onto, conflicts, step, total }: GitOperation) => {
  const count = conflicts.length;

  return {
    doing: OPERATIONS[kind][onto ? 'onto' : 'verb'],
    stands: [
      step && total ? ` (step ${step} of ${total})` : '',
      count
        ? ` stopped on ${count} ${count === 1 ? 'conflict' : 'conflicts'}. Resolve them, then continue.`
        : ' is waiting to continue.',
    ].join(''),
  };
};
