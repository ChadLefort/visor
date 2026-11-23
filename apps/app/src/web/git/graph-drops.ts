import type { GitAction, GitGraphRow, GitPill, GitStatus } from '@visor/shared/git';
import { createContext } from 'react';

import type { GitActions } from './git-actions';

export const COMMIT_TYPE = 'application/x-visor-git-commit';
export const BRANCH_TYPE = 'application/x-visor-git-branch';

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

export type Dragged =
  { type: 'branch'; name: string } | { type: 'commit'; id: string; short: string };

/** What dropping a branch or a commit on a pill offers, or nothing when it means nothing there. */
export const pillDrop = (
  pill: GitPill,
  dragged: Dragged,
  status: GitStatus,
  actions: Pick<GitActions, 'run' | 'choose'>,
) => {
  if (pill.kind === 'remote' && dragged.type === 'branch') {
    const remote = status.remotes.find((name) => pill.name.startsWith(`${name}/`));

    if (remote) void actions.run({ kind: 'push', branch: dragged.name, remote, force: false });

    return;
  }

  if (pill.kind !== 'branch') return;

  if (dragged.type === 'commit') {
    void actions.run({ kind: 'cherry-pick', commits: [dragged.id], onto: pill.name });

    return;
  }

  if (dragged.name === pill.name) return;

  actions.choose({
    title: `${dragged.name} onto ${pill.name}`,
    options: [
      {
        label: `Merge into ${pill.name}`,
        action: { kind: 'merge', branch: dragged.name, into: pill.name },
      },
      ...(dragged.name === status.branch
        ? [
            {
              label: `Rebase onto ${pill.name}`,
              action: { kind: 'rebase', onto: pill.name } as const,
            },
          ]
        : []),
      {
        label: `Fast-forward ${pill.name}`,
        action: { kind: 'fast-forward', branch: pill.name, to: dragged.name },
      },
    ],
  });
};

/** What the graph's pills need to take drops: the checkout's status and the actions to preview. */
export type GraphDrops = { status: GitStatus; actions: Pick<GitActions, 'run' | 'choose'> };

export const GraphDropsContext = createContext<GraphDrops | undefined>(undefined);
