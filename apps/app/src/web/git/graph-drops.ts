import type { GitAction, GitGraphRow, GitPill, GitStatus } from '@visor/shared/git';

export const COMMIT_TYPE = 'application/x-visor-git-commit';
export const BRANCH_TYPE = 'application/x-visor-git-branch';

/** An action a drop or a menu offers, with its label and, for a drop, what it does in a line. */
export type GraphOption = { label: string; detail?: string; action: GitAction };

type Rewrite = Extract<GitAction, { kind: 'rewrite' }>;

/** The checked-out branch's own commits as loaded, oldest first, all picked as they are. */
const ownSteps = (rows: readonly GitGraphRow[]): Rewrite['steps'] =>
  rows
    .filter((row) => row.own)
    .toReversed()
    .map((row) => ({ commit: row.id, step: 'pick' }));

const rewrite = (status: GitStatus, steps: Rewrite['steps']): Rewrite | undefined =>
  status.forkPoint ? { kind: 'rewrite', base: status.forkPoint, steps } : undefined;

/**
 * Moves one of the branch's own commits to just above or below another, as the graph shows them,
 * newest at the top.
 */
export const reorderCommit = (
  rows: readonly GitGraphRow[],
  status: GitStatus,
  moved: string,
  target: string,
  position: 'before' | 'after',
) => {
  const steps = ownSteps(rows).filter(({ commit }) => commit !== moved);
  const at = steps.findIndex(({ commit }) => commit === target);

  if (at < 0) return;

  // Above in the graph is newer, which is later in a rewrite's oldest-first steps.
  steps.splice(position === 'before' ? at + 1 : at, 0, { commit: moved, step: 'pick' });

  return rewrite(status, steps);
};

/** Joins one of the branch's own commits into another, which keeps its message or both. */
export const joinCommit = (
  rows: readonly GitGraphRow[],
  status: GitStatus,
  moved: string,
  into: string,
  step: 'squash' | 'fixup',
) => {
  const steps = ownSteps(rows).filter(({ commit }) => commit !== moved);
  const at = steps.findIndex(({ commit }) => commit === into);

  if (at < 0) return;

  steps.splice(at + 1, 0, { commit: moved, step });

  return rewrite(status, steps);
};

/** What a drag carries: a branch by its label, or a commit by its row. */
export type Dragged =
  { type: 'branch'; name: string } | { type: 'commit'; id: string; short: string };

/** What dropping a branch or a commit on a label offers, likeliest first; nothing where it means nothing. */
export const pillDrops = (pill: GitPill, dragged: Dragged, status: GitStatus): GraphOption[] => {
  if (pill.kind === 'remote' && dragged.type === 'branch') {
    const remote = status.remotes.find((name) => pill.name.startsWith(`${name}/`));

    return remote
      ? [
          {
            label: `Push to ${remote}`,
            detail: `Sends ${dragged.name} to ${remote}`,
            action: { kind: 'push', branch: dragged.name, remote, force: false },
          },
        ]
      : [];
  }

  if (pill.kind !== 'branch') return [];

  if (dragged.type === 'commit')
    return [
      {
        label: `Cherry-pick onto ${pill.name}`,
        detail: `Copies ${dragged.short} onto ${pill.name} as a new commit`,
        action: { kind: 'cherry-pick', commits: [dragged.id], onto: pill.name },
      },
    ];

  if (dragged.name === pill.name) return [];

  return [
    ...(dragged.name === status.branch
      ? [
          {
            label: `Rebase onto ${pill.name}`,
            detail: `Replays this branch's commits on top of ${pill.name}`,
            action: { kind: 'rebase', onto: pill.name } as const,
          },
        ]
      : []),
    {
      label: `Merge into ${pill.name}`,
      detail: `Adds a merge commit to ${pill.name}`,
      action: { kind: 'merge', branch: dragged.name, into: pill.name },
    },
    {
      label: `Fast-forward ${pill.name}`,
      detail: `Moves ${pill.name} up to ${dragged.name}, if it hasn't moved on`,
      action: { kind: 'fast-forward', branch: pill.name, to: dragged.name },
    },
  ];
};

/**
 * What dropping a whole row on another offers: what its branch, or else its commit, dropped on the
 * other row's branch label would, so a drag needn't find the label itself.
 */
export const rowDrops = (moving: GitGraphRow, target: GitGraphRow, status: GitStatus) => {
  const onto = target.pills.find((pill) => pill.kind === 'branch');
  const branch = moving.pills.find((pill) => pill.kind === 'branch');

  if (!onto || moving.id === target.id) return { title: '', options: [] };

  const dragged: Dragged = branch
    ? { type: 'branch', name: branch.name }
    : { type: 'commit', id: moving.id, short: moving.short };

  return {
    title: `${branch?.name ?? moving.short} onto ${onto.name}`,
    options: pillDrops(onto, dragged, status),
  };
};

/** What one of the branch's own commits dropped on another offers. */
export const joinDrops = (
  rows: readonly GitGraphRow[],
  status: GitStatus,
  moved: string,
  into: string,
): GraphOption[] =>
  (
    [
      [
        'Squash, keeping both messages',
        'Joins the two commits into one',
        joinCommit(rows, status, moved, into, 'squash'),
      ],
      [
        'Fix up, keeping only its message',
        'Folds the change in, dropping its message',
        joinCommit(rows, status, moved, into, 'fixup'),
      ],
    ] as const
  ).flatMap(([label, detail, action]) => (action ? [{ label, detail, action }] : []));
